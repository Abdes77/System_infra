// pnpm rehearse:upgrade: a release goes out while people work (SPEC R51, KPI K4).
//
//  1. Database `erp_rehearsal` is rebuilt (dropped, migrated, seeded with its tenants in the old
//     form, storage 1: `pnpm seed --storage 1`); the seeded records are then made pre-T03 data
//     (T03S11): as the migrator, tenant by tenant, their `tenant.record_versions` and
//     `tenant.record_links` rows are deleted; their audit rows and reference values stay, so the
//     online steps 0300 and 0301 of step 6 have real work. In acme and in globex a whole-body
//     override of a page and of a role is published through the store
//     (tools/rehearse/overrides.ts); the online steps of earlier releases (every step before 0250:
//     0002, 0100, 0101) run to their end, as the release before left them
//     (tools/rehearse/online-earlier.ts); when the release before has `tenant.legal_entities`
//     (its provisioning made one default entity each), the seeded tenants' rows are deleted as
//     the superuser, so that step 1415 has every tenant to do under load; when it has not (hold
//     mode on track T14E: migrations 1410 to 1412 come with this release, in step 4), there is
//     nothing to delete and the tenants have no default entity by themselves; build A of the
//     current tree is made and its API and files are put behind the switch proxy
//     (tools/rehearse/proxy.mjs).
//  2. The load (tools/rehearse/load.mjs) starts: mixed reads and writes as three seeded users,
//     at LOAD_RATE requests per second, until the end.
//  3. A browser session opens on build A and visits the dashboard only.
//  4. The rehearsal migration (tools/rehearse/migrations/9999_rehearsal.sql, an additive column)
//     is applied with `pnpm db:migrate`.
//  5. Build B (a later build id) is made and its API started; the proxy switches to B; A is sent
//     SIGTERM, answers its open requests and stops.
//  6. The online steps, under load: `pnpm db:online --target rehearsal` runs to its end, with
//     0250_records_split (track T02B: the move to the split record tables), 0300_record_versions and 0301_record_links (track T03: the history and the links of the
//     existing records; the rows each wrote, the `rows` of their maintenance audit rows, go into
//     `K4_RESULT` as `online.rows`), 0400 (configurations to rows, storage 2), 0401 (whole-body
//     overrides to patches) and 1415 (every tenant's default legal entity); the
//     steps of earlier releases are done since step 1 and skipped (their waits, such as the 60
//     seconds of 0101, would only keep the load going and grow the job backlog it leaves). The
//     rehearsal fails when a step failed, a tenant was reported as failed or skipped
//     (tools/rehearse/online.mjs), or afterwards a tenant is not in storage 2 with its overrides
//     as patches (`tools/config/storage.ts --check rows` and `--check patches`, and
//     `tools/rehearse/overrides.ts --verify`), or an active tenant has no default entity. Just
//     before the steps every active tenant must lack its default entity (so 1415 does real work
//     under load); the default entities step 1415 made go into `K4_RESULT` as
//     `online.entitiesMade`, the seeded rows deleted in step 1 as `online.entitiesDeleted`.
//  7. The old browser session edits a record and opens the deals board, a block it had not loaded.
//  8. Once the load made at least MIN_REQUESTS requests it stops; the totals are printed, with the
//     line `K4_RESULT {...}` for tools/kpi/k4.mjs. Its member `latencyBy` (TPERFS04a) says where
//     the time goes: the load's latency per phase (`before` step 4; `switch` from step 4 until 10
//     seconds after build B's first answer; `online` while step 6 runs, its checks included;
//     `after` the rest), per operation and per build (`latencyBy` of tools/rehearse/load.mjs).
//
// Workers (T02AS19): beside each API runs a worker of the same build (tools/rehearse/worker.ts,
// `node --import tsx`, BUILD_ID = the API's build id): worker A from step 1, worker B from step 5,
// started with API B; the switch waits for worker B's first heartbeat. Both run the product's jobs
// and probe `rehearsal.probe` (`record.updated`, one audit row per event through `ctx.commit`);
// worker B also runs `rehearsal.probe.b` (`record.created`), a subscriber build A does not have.
// While both heartbeats show, A must leave `record.created` events for B. Worker A gets SIGTERM
// once API A has drained and must exit 0 within 30 seconds. After the load the rehearsal waits
// (at most 90 seconds) until nothing is due and nothing waits, then counts over the events of the
// two topics the load wrote: `events`; `lost` (`record.updated` without "done" of
// `rehearsal.probe`, `record.created` committed after worker B's first heartbeat without "done"
// of `rehearsal.probe.b`, either topic without `processed_at`); `twice` (events with more than
// one audit row of a probe). They go into `K4_RESULT` as `jobs`.
//
// Hold mode (T06BS07a, KPI K4 of a track's own migrations): on a branch whose migration files
// `main` does not have (`heldMigrations`: added since `git merge-base HEAD origin/main`, else
// `main`, committed or not), those files are held back from step 1 and applied in step 4,
// together with the rehearsal migration, while the load runs. The release before is then `main`'s
// tree at that merge base (`git archive` into .tmp/rehearse-base, `pnpm install --offline`): step
// 1 migrates, seeds, publishes the overrides and runs the earlier online steps with its code, and
// build A, API A and worker A are made from it, because the branch's own code may need the held
// migrations (its seed and its request path do). Builds B and the steps after 4 are the branch's.
// The rehearsal fails when a held file was applied before step 4 or is missing after it;
// `K4_RESULT.held` names the files (`base`, `files`). On `main` itself nothing is held and the
// rehearsal is the one of before. `--split` never holds.
//
// Exits 0 when the script ran to the end, whatever the failure count; 1 when a step of the
// rehearsal itself failed (no result line then).
//
// `--split` (`pnpm rehearse:split`, KPI KS1, docs/design/part-02.md section 9 "K4 for the
// switch"): the move from the old record tables to the split ones, the way it happens at a
// release. Step 1 sets `storage.defaults` (key `records`) to `legacy` as the migrator before the
// seed, so the seed lands in `tenant.records`. In step 6 `pnpm db:online --target rehearsal`
// (whose first step of this release is 0250_records_split) runs as a child while the load goes
// on; its `records-split:` lines are kept and the load marks the time of each tenant line (the
// flip). The load then stops after at least MIN_REQUESTS
// requests, at least 1,000 after the last flip, and once it has answers for more than 1,000
// records. Then, for every tenant the load used, as the migrator with the tenant set, each
// record's live row of `tenant.records_v2` is compared with the last answer the API gave for it
// (`compareRecords` of tools/rehearse/lib.mjs). Prints `KS1_RESULT {...}` after `K4_RESULT`,
// appends a KS1 row to docs/KPI_LOG.md (step tag `KS1_STEP`, else the current step, else
// `manual`) and exits 1 unless every KS1 target is met (`ks1Verdict`).
//
// `--logs` (`pnpm rehearse:logs`, KPI KL1, docs/design/part-11.md 2.3 and section 9): the switch
// of the audit log to the dated tables, the way it happens at a release. As `--split` does for
// records, step 1 sets the flag `logs` of `lifecycle.settings` to `legacy` as the migrator before
// the seed, so the seed, the load and both builds write the old tables `tenant.audit_log` and
// `tenant.outbox`. Just before step 6, every audit row readers see of the tenants the load uses is
// kept by id with a hash of its columns (table `kl1.before` of the rehearsal database). Step 6's
// `pnpm db:online --target rehearsal` runs `1150_logs_switch` under load: it sets the flag to
// `v2`, waits until no process can still write the old tables, copies and deletes. After the
// load, per tenant the load used (`logsCountSql`): the rows kept before the switch that are gone
// or changed, the audit rows of the load's users against the writes the load got a good answer
// for (`stats.writes` of tools/rehearse/load.mjs), ids seen twice through the readers' source,
// old rows still beside an equal or a different twin, and the step's `mismatched`; the events
// are the `jobs` counts above. Prints `KL1_RESULT {...}` after `K4_RESULT` and exits 1 unless every
// KL1 target is met (`kl1Verdict` of tools/rehearse/lib.mjs); `pnpm kpi:logs` records it.
//
// `--archive` (`pnpm rehearse:archive`, KPI KL5, docs/design/part-11.md 2.16 and section 9): an old
// audit month leaves the database between two releases, so nothing is held back, the seed is the
// product's own (storage 2, the log flag `v2`) and steps 3 to 7 do not run: build A, its API, its
// worker, the proxy and the load are those of steps 1 and 2. Before the load, `pnpm db:parts
// --from` makes the parts from the month 15 months back on and 1,000 more tenants (`archive-<n>`)
// get 1 to 50 audit rows each in it; the load starts once the worker has done the first schedules
// of all those tenants (`firstSchedulesDone`). Under load, in this process, `runLifecycleTick` runs
// with its real parts, a budget of 20 seconds and a clock an hour later per call, until the month's
// archive run is `copied`; its files go to an ops store under .tmp/rehearse. Then `pnpm db:parts`
// drops the month, while requests of `audit.list` for that month are timed: those of the admin of
// ARCHIVE_READER, a tenant of the seed whose feature `audit.log` is switched on and which has rows
// of the month beside the 1,000 (they have no member who could ask), answered by an API process of
// its own (API B, the build of A). The month after it is due too,
// but its run is still queued then, so one month leaves. Once the load made MIN_REQUESTS requests it
// stops, the files are compared with the rows planted (`compareArchive`) and `KL5_RESULT {...}` is
// printed; exits 1 unless every KL5 target is met (`kl5Verdict`). Nothing stays behind but the
// rehearsal database.
import { fork, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { buildId, buildTimestamp } from '../build/build-id.mjs';
import { literal, psql } from '../db/lib.mjs';
import { freePorts, root } from '../dev/lib.mjs';
import { logRow, stepTag } from '../kpi/k3.mjs';
import {
  apiSession,
  archiveMonth,
  changedParts,
  codeFor,
  compareArchive,
  compareRecords,
  hostRequest,
  inboxFor,
  KL5,
  KS1,
  kl1Tenant,
  kl1Totals,
  kl1Verdict,
  kl5Verdict,
  ks1Row,
  ks1Verdict,
  parseSplitLine,
  sleep,
} from './lib.mjs';
import {
  defaultEntityProblems,
  earlierSteps,
  onlineProblems,
  REQUIRED_STEPS,
  readOnlineSteps,
} from './online.mjs';

// Both log tables of a database (the flag `logs` decides which one a save writes; a fresh database
// writes the new ones): the audit rows of the new table and the rows of the old table without a
// twin in it, and the outbox rows of both. The tools cannot import `logs.ts` of `@erp/db`.
const AUDIT_COLUMNS =
  'tenant_id, id, at, actor_user_id, actor_staff_id, action, object_kind, object_id, detail, request_id';
const OUTBOX_COLUMNS =
  'tenant_id, id, topic, payload, created_at, available_at, attempts, processed_at';
const AUDIT_ALL = `(select ${AUDIT_COLUMNS} from tenant.audit_log_v2
  union all
  select ${AUDIT_COLUMNS} from tenant.audit_log o
   where not exists (select from tenant.audit_log_v2 t where t.tenant_id = o.tenant_id and t.id = o.id))`;
const OUTBOX_ALL = `(select ${OUTBOX_COLUMNS} from tenant.outbox_v2
  union all
  select ${OUTBOX_COLUMNS} from tenant.outbox)`;

export const DATABASE = 'erp_rehearsal';
export const MIN_REQUESTS = 5000;
export const MIN_RATE = 50;
const RATE = Math.max(MIN_RATE, Number(process.env.LOAD_RATE || 60));
const PORT = Number(process.env.REHEARSAL_PORT || 3400);
const API_PORT = { A: PORT + 10, B: PORT + 11 };
const TENANT = 'acme';
const HOST = `${TENANT}.localhost:${PORT}`;
/** The users of the load (three seeded users, two workspaces) and of the browser session. */
export const LOAD_USERS = [
  { email: 'sales@acme.test', host: HOST },
  { email: 'sales2@acme.test', host: HOST },
  { email: 'admin@globex.test', host: `globex.localhost:${PORT}` },
];
const BROWSER_USER = 'admin@acme.test';
const WORK = join(root, '.tmp', 'rehearse');
const INBOX = join(WORK, 'inbox');
const MIGRATION = 'tools/rehearse/migrations/9999_rehearsal.sql';
/** Hold mode: the tree of the release before (`main` at the merge base), with its packages. */
const BASE_DIR = join(root, '.tmp', 'rehearse-base');
/** The migration files of a branch, as `git` names them. */
const MIGRATION_FILE = /^packages\/db\/migrations\/(platform|tenant)\/[^/]+\.sql$/;
/** The topics the load writes (packages/records/src/store/write.ts). */
export const TOPICS = ['record.created', 'record.updated'];
/** How long a worker may take to stop after SIGTERM, and the queue to empty after the load. */
const WORKER_STOP_MS = 30_000;
const SETTLE_MS = 90_000;
/** `pnpm rehearse:split`: the switch to the split record tables under load (KS1). */
const SPLIT = process.argv.includes('--split');
/** `pnpm rehearse:logs`: the switch of the audit log to the dated tables under load (KL1). */
const LOGS = process.argv.includes('--logs');
/** `pnpm rehearse:archive`: an old audit month archived and dropped under load (KL5). */
const ARCHIVE = process.argv.includes('--archive');
/** --archive: the ops store of the run, removed with WORK at its end. */
const OPS = join(WORK, 'ops');
/** --archive: the budget of one lifecycle tick, and the ticks after which the copy is given up. */
const TICK_BUDGET_MS = 20_000;
const MAX_TICKS = 60;
/** The online step of the audit log switch, whose state holds `copied`, `deleted`, `mismatched`. */
export const LOGS_STEP = '1150_logs_switch';
/** The audit actions of a record save of the load (packages/records/src/store/write.ts). */
export const SAVE_ACTIONS = ['record.create', 'record.update'];
/** Records with an answer the load must have, beyond KS1's minimum, before it stops. */
const SEEN_MARGIN = 100;

const PASSWORDS = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
  ops: 'erp_ops_local',
  migrator: 'erp_migrator_local',
};

/** The connection variables of the rehearsal database (the `rehearsal` target of @erp/db). */
export function rehearsalDbEnv() {
  const out = {};
  for (const [role, password] of Object.entries(PASSWORDS)) {
    const url = `postgres://erp_${role}:${password}@localhost:5432/${DATABASE}`;
    out[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url;
    out[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url;
  }
  // The queue's role reaches the tenant database only (tenancy.md §1.8): no platform URL.
  out.DISPATCH_TENANT_DATABASE_URL = `postgres://erp_dispatch:erp_dispatch_local@localhost:5432/${DATABASE}`;
  return out;
}

/**
 * The environment of the rehearsal's commands, servers and workers: `base` without any database
 * URL of its own, and the rehearsal database's. A URL left in the shell would otherwise stay: a
 * further tenant database (`<ROLE>_TENANT_DATABASE_URL_<ID>`, `DISPATCH_…_<ID>`) would be walked
 * by the workers and the online step next to the rehearsal database.
 */
export function rehearsalEnv(base = process.env) {
  const kept = Object.entries(base).filter(([name]) => !name.includes('DATABASE_URL'));
  return { ...Object.fromEntries(kept), ...rehearsalDbEnv() };
}

/** One statement on the rehearsal database as the migrator (row-level security applies). */
function asMigrator(query) {
  const url = `postgres://erp_migrator:${PASSWORDS.migrator}@localhost:5432/${DATABASE}`;
  return psql(query, { db: url });
}

const env = {
  ...rehearsalEnv(),
  APP_DOMAIN: `localhost:${PORT}`,
  APP_ENV: 'development',
  FAKE_INBOX_DIR: INBOX,
  RESEND_API_KEY: '',
  STRIPE_SECRET_KEY: '',
  MIN_CLIENT_BUILD: '', // a compatible release: build A's pages keep working against B
};
delete env.BUILD_ID;

const log = (line) => console.log(`rehearse: ${line}`);
const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;

function run(command, args, extra = {}, cwd = root) {
  const r = spawnSync(command, args, { cwd, env: { ...env, ...extra }, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`"${command} ${args.join(' ')}" failed (${r.status})`);
}

/** The lines `git` prints in the repository; throws when it fails. */
function gitLines(args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr ?? '').trim()}`);
  return r.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

/**
 * Hold mode: the migration files of this branch that `main` does not have. `base` is
 * `git merge-base HEAD origin/main` (else `main`; null when neither is known, and then nothing is
 * held); `files` are those `git diff --name-only --diff-filter=A <base>` names under
 * packages/db/migrations (committed or only in the working tree) and the untracked new ones there,
 * sorted. On `main` itself the list is empty.
 */
export function heldMigrations(git = gitLines) {
  let base = null;
  for (const ref of ['origin/main', 'main']) {
    try {
      const [sha] = git(['merge-base', 'HEAD', ref]);
      if (sha && /^[0-9a-f]{40,64}$/.test(sha)) {
        base = sha;
        break;
      }
    } catch {
      // that ref is not known here: try the next
    }
  }
  if (!base) return { base: null, files: [] };
  const added = git([
    'diff',
    '--name-only',
    '--diff-filter=A',
    base,
    '--',
    'packages/db/migrations',
  ]);
  const untracked = git([
    'ls-files',
    '--others',
    '--exclude-standard',
    '--',
    'packages/db/migrations',
  ]);
  const files = [...new Set([...added, ...untracked])].filter((f) => MIGRATION_FILE.test(f)).sort();
  return { base, files };
}

/** `kind/name` of a held file, as the ledger `meta.schema_migrations` keeps it. */
export const ledgerName = (file) => file.split('/').slice(-2).join('/');

/** The held files (`kind/name`) the rehearsal database's ledger lists as applied. */
function appliedOf(held) {
  if (held.length === 0) return [];
  const names = `array[${held.map((f) => literal(ledgerName(f))).join(', ')}]::text[]`;
  const text = sql(
    `select string_agg(kind || '/' || name, ',' order by kind, name) from meta.schema_migrations
      where kind || '/' || name = any(${names})`,
  );
  return text === '' ? [] : text.split(',');
}

/**
 * Hold mode: `main`'s tree at `base` in BASE_DIR, its packages installed from the store (the
 * lockfile is the branch's or older, so nothing is fetched). Returns the folder.
 */
function prepareBase(base) {
  rmSync(BASE_DIR, { recursive: true, force: true });
  mkdirSync(BASE_DIR, { recursive: true });
  const r = spawnSync('sh', ['-c', `git archive ${base} | tar -x -C "${BASE_DIR}"`], {
    cwd: root,
    stdio: 'inherit',
  });
  if (r.status !== 0) throw new Error(`could not extract the tree of ${base} (${r.status})`);
  run('pnpm', ['install', '--offline', '--frozen-lockfile'], {}, BASE_DIR);
  return BASE_DIR;
}

/**
 * The id of the next build at `now` (docs/ARCHITECTURE.md §4 item 2). Ids are compared as
 * strings, so the next one must sort after `previous`: within the same second it takes the
 * second after.
 */
export function nextBuildId(previous, now = new Date()) {
  const id = buildId({}, now);
  if (id > previous) return id;
  const stamp = previous.slice(0, previous.indexOf('-'));
  const at = Date.UTC(
    Number(stamp.slice(0, 4)),
    Number(stamp.slice(4, 6)) - 1,
    Number(stamp.slice(6, 8)),
    Number(stamp.slice(9, 11)),
    Number(stamp.slice(11, 13)),
    Number(stamp.slice(13, 15)) + 1,
  );
  return `${buildTimestamp(new Date(at))}${id.slice(id.indexOf('-'))}`;
}

/**
 * As `run`, without blocking this process: the load's progress messages keep arriving while
 * the command runs, so the requests made meanwhile are counted.
 */
async function runAsync(command, args, extra = {}) {
  const child = spawn(command, args, { cwd: root, env: { ...env, ...extra }, stdio: 'inherit' });
  const status = await new Promise((resolve) => {
    child.once('error', () => resolve(-1));
    child.once('exit', (code) => resolve(code));
  });
  if (status !== 0) throw new Error(`"${command} ${args.join(' ')}" failed (${status})`);
}

const children = new Set();
function track(child) {
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

function exited(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) resolve(child.exitCode);
    else child.once('exit', (code) => resolve(code));
  });
}

async function waitFor(what, test, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await test()) return;
    await sleep(250);
  }
  throw new Error(`${what}: not ready after ${timeoutMs / 1000} s`);
}

function startApi(name, id, cwd = root) {
  const child = track(
    spawn(process.execPath, ['--import', 'tsx', 'apps/client/server/index.ts'], {
      cwd,
      env: {
        ...env,
        PORT: String(API_PORT[name]),
        BUILD_ID: id,
        TSX_TSCONFIG_PATH: join(cwd, 'tools/dev/tsconfig.json'),
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    }),
  );
  return child;
}

/** The worker beside API `name` (tools/rehearse/worker.ts); its lines are passed on, prefixed. */
function startJobWorker(name, id, cwd = root) {
  const child = track(
    spawn(process.execPath, ['--import', 'tsx', 'tools/rehearse/worker.ts'], {
      cwd,
      env: {
        ...env,
        BUILD_ID: id,
        REHEARSAL_BUILD: name,
        TSX_TSCONFIG_PATH: join(cwd, 'tools/dev/tsconfig.json'),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );
  createInterface({ input: child.stdout }).on('line', (line) => log(`worker ${name}: ${line}`));
  return child;
}

/** One value of the rehearsal database, as text. */
const sql = (query) => psql(query, { db: DATABASE });
/** The lines of a query's answer, empty lines left out. */
const sqlLines = (query) => sql(query).split('\n').filter(Boolean);
/**
 * The active tenants and the tenants with a default legal entity, as two separate queries, never
 * one joining the platform and tenant schemas.
 */
const defaultEntities = () => ({
  active: sqlLines(`select id from platform.tenants where status = 'active'`),
  withDefault: sqlLines('select tenant_id from tenant.legal_entities where is_default'),
});
/** The database's time now, as text (compared with `created_at` in the database). */
const dbNow = () => sql('select now()::text');

/** The online steps whose written rows the rehearsal reports, by the audit action of their pages. */
export const ONLINE_STEPS = {
  '0300_record_versions': 'records.versions.backfill',
  '0301_record_links': 'records.links.backfill',
};

/**
 * Makes the seeded records pre-T03 data: as the migrator (under row security, one tenant at a
 * time), deletes every row of `tenant.record_versions` and `tenant.record_links`. Their audit rows
 * and reference values stay. Returns the rows deleted.
 */
function makePreT03() {
  const tenants = sql("select string_agg(id::text, ' ' order by id) from platform.tenants")
    .split(' ')
    .filter(Boolean);
  const removed = { versions: 0, links: 0 };
  for (const id of tenants) {
    const [versions, links] = sql(
      `set role erp_migrator;
       select set_config('app.tenant_id', ${literal(id)}, false);
       with v as (delete from tenant.record_versions returning 1),
            l as (delete from tenant.record_links returning 1)
       select (select count(*) from v) || ' ' || (select count(*) from l);`,
    )
      .split('\n')
      .pop()
      .split(' ')
      .map(Number);
    removed.versions += versions;
    removed.links += links;
  }
  return removed;
}

/** The rows the online steps of `ONLINE_STEPS` wrote, from the `rows` of their maintenance audit rows. */
function onlineRows() {
  const parts = Object.entries(ONLINE_STEPS).map(
    ([step, action]) =>
      `${literal(step)}, coalesce(sum((detail->>'rows')::int) filter (where action = ${literal(action)}), 0)`,
  );
  const actions = Object.values(ONLINE_STEPS).map(literal).join(', ');
  return JSON.parse(
    sql(
      `select json_build_object(${parts.join(', ')})::text from ${AUDIT_ALL} src where action in (${actions})`,
    ),
  );
}

/** Waits for the first heartbeat of the worker of build `id`; resolves to its `seen_at`. */
async function firstBeat(name, id) {
  let seen = '';
  await waitFor(`worker ${name}`, async () => {
    seen = sql(
      `select coalesce(min(seen_at)::text, '') from jobs.workers where build = ${literal(id)}`,
    );
    return seen !== '';
  });
  return seen;
}

/** Sends SIGTERM and resolves to the exit code and the time it took; throws after 30 s. */
async function stopJobWorker(name, child) {
  const t = Date.now();
  child.kill('SIGTERM');
  let timer;
  const code = await Promise.race([
    exited(child),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve('timeout'), WORKER_STOP_MS);
    }),
  ]);
  clearTimeout(timer);
  const ms = Date.now() - t;
  if (code === 'timeout') {
    child.kill('SIGKILL');
    throw new Error(`worker ${name} did not stop within ${WORKER_STOP_MS / 1000} s of SIGTERM`);
  }
  log(`worker ${name} exited (exit ${code}) ${ms} ms after SIGTERM`);
  if (code !== 0) throw new Error(`worker ${name} exited ${code} after SIGTERM`);
  return { code, ms };
}

const TOPIC_LIST = TOPICS.map(literal).join(', ');

/** Pointers of the two topics, due pointers of any topic and queue jobs not yet finished. */
function pending() {
  return JSON.parse(
    sql(`select json_build_object(
      'pointers', (select count(*) from jobs.due where topic in (${TOPIC_LIST}) or run_at <= now()),
      'jobs', (select count(*) from pgboss.job where state in ('created', 'retry', 'active')))`),
  );
}

/** Waits until nothing is due and nothing waits, for at most 90 seconds. */
async function settled() {
  const until = Date.now() + SETTLE_MS;
  let left = pending();
  while (left.pointers + left.jobs > 0 && Date.now() < until) {
    await sleep(1000);
    left = pending();
  }
  if (left.pointers + left.jobs > 0) {
    log(
      `warning: after ${SETTLE_MS / 1000} s, ${left.pointers} pointer(s) and ${left.jobs} job(s) remain`,
    );
  }
  return left;
}

/**
 * The job counts over the events of the two topics committed since `since` (the load's start).
 * `beatB`: worker B's first heartbeat; `stopA`: when worker A had exited.
 */
export function jobCountsSql({ since, beatB, stopA }) {
  const t = (v) => `${literal(v)}::timestamptz`;
  const done = (job) => `exists (select 1 from tenant.jobs_done d
      where d.tenant_id = o.tenant_id and d.outbox_id = o.id and d.job = ${literal(job)})`;
  return `with ev as (
    select o.topic, o.created_at, o.processed_at is not null as processed,
      ${done('rehearsal.probe')} as probe, ${done('rehearsal.probe.b')} as probe_b
    from ${OUTBOX_ALL} o where o.topic in (${TOPIC_LIST}) and o.created_at >= ${t(since)}
  ), runs as (
    select tenant_id, detail->>'ref' as ref from ${AUDIT_ALL} src where action = 'rehearsal.probe'
    group by tenant_id, detail->>'ref', detail->>'job' having count(*) > 1
  )
  select json_build_object(
    'events', (select count(*) from ev),
    'updatedWithoutProbe', (select count(*) from ev where topic = 'record.updated' and not probe),
    'createdWithoutProbeB', (select count(*) from ev
      where topic = 'record.created' and created_at >= ${t(beatB)} and not probe_b),
    'unprocessed', (select count(*) from ev where not processed),
    'twice', (select count(*) from (select distinct tenant_id, ref from runs) r),
    'createdAfterBeatB', (select count(*) from ev
      where topic = 'record.created' and created_at >= ${t(beatB)}),
    'createdBothAlive', (select count(*) from ev
      where topic = 'record.created' and created_at >= ${t(beatB)} and created_at <= ${t(stopA)}),
    'reachedBothAlive', (select count(*) from ev
      where topic = 'record.created' and created_at >= ${t(beatB)} and created_at <= ${t(stopA)}
        and probe_b))`;
}

/** `jobs` of the result line: `events`, `lost`, `twice`, and what they are made of. */
export function jobsOf(c) {
  return {
    events: c.events,
    lost: c.updatedWithoutProbe + c.createdWithoutProbeB + c.unprocessed,
    twice: c.twice,
    lostBy: {
      updatedWithoutProbe: c.updatedWithoutProbe,
      createdWithoutProbeB: c.createdWithoutProbeB,
      unprocessed: c.unprocessed,
    },
    created: {
      afterBeatB: c.createdAfterBeatB,
      bothAlive: c.createdBothAlive,
      bothAliveReachedB: c.reachedBothAlive,
    },
  };
}

async function apiReady(name) {
  await waitFor(`API ${name}`, async () => {
    try {
      const r = await hostRequest(API_PORT[name], `localhost:${PORT}`, '/api/health', {
        timeoutMs: 2000,
      });
      return r.status === 200;
    } catch {
      return false;
    }
  });
}

/** The child process of the switch proxy, with `ask(message)` that awaits its answer. */
async function startProxy() {
  const child = track(fork(join(root, 'tools/rehearse/proxy.mjs'), ['--port', String(PORT)]));
  let next = 0;
  const waiting = new Map();
  child.on('message', (m) => {
    if (m?.type === 'ok') {
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    }
  });
  await new Promise((resolve, reject) => {
    child.once('message', (m) =>
      m?.type === 'listening' ? resolve() : reject(new Error('proxy')),
    );
    child.once('exit', () => reject(new Error('the proxy stopped')));
  });
  return {
    child,
    ask(message) {
      const id = ++next;
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        child.send({ ...message, id });
      });
    },
  };
}

/** The child process of the load; resolves once its users are signed in. */
async function startLoad() {
  const options = {
    port: PORT,
    users: LOAD_USERS,
    inboxDir: INBOX,
    rate: RATE,
    label: 'Rehearsal',
  };
  const child = track(fork(join(root, 'tools/rehearse/load.mjs'), [JSON.stringify(options)]));
  const state = { total: 0, failed: 0, seen: 0, done: null };
  const marks = [];
  await new Promise((resolve, reject) => {
    child.on('message', (m) => {
      if (m?.type === 'ready') resolve();
      else if (m?.type === 'error') reject(new Error(`load: ${m.message}`));
      else if (m?.type === 'progress') {
        Object.assign(state, { total: m.total, failed: m.failed, seen: m.seen ?? 0 });
      } else if (m?.type === 'marked') marks.shift()?.(m.total);
      else if (m?.type === 'done') state.done = m.stats;
    });
    child.once('exit', (code) => reject(new Error(`the load stopped (${code})`)));
  });
  return {
    state,
    /** Marks the start of a phase (`switch`, `online`, `after`) for `latencyBy`. */
    phase(name) {
      child.send({ type: 'phase', name, at: Date.now() });
    },
    /** The number of requests the load has answered now. */
    mark(name) {
      return new Promise((resolve) => {
        marks.push(resolve);
        child.send({ type: 'mark', name });
      });
    },
    async stop() {
      child.send({ type: 'stop' });
      await exited(child);
      if (!state.done) throw new Error('the load sent no totals');
      return state.done;
    },
  };
}

/**
 * `pnpm db:online --target rehearsal` as a child, while the load goes on. Resolves to the tenant
 * lines of `0250_records_split` (`parseSplitLine`) and the load's count at the last of them;
 * rejects when the command fails.
 */
function runOnline(load) {
  return new Promise((resolve, reject) => {
    const child = track(
      spawn('pnpm', ['db:online', '--target', 'rehearsal'], {
        cwd: root,
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
      }),
    );
    const tenants = [];
    const marks = [];
    createInterface({ input: child.stdout }).on('line', (line) => {
      log(`db:online: ${line}`);
      const t = parseSplitLine(line);
      if (t) {
        tenants.push(t);
        marks.push(load.mark('flip'));
      }
    });
    child.on('error', reject);
    child.on('close', async (code) => {
      if (code !== 0) {
        reject(new Error(`"pnpm db:online --target rehearsal" failed (${code})`));
        return;
      }
      const totals = await Promise.all(marks);
      resolve({ tenants, flipTotal: totals.at(-1) ?? null });
    });
  });
}

/** Every tenant of the rehearsal database and its effective record layout. */
function storageStates() {
  const ids = sql('select id::text from platform.tenants order by id').split('\n').filter(Boolean);
  const fallback = sql(`select value from storage.defaults where key = 'records'`);
  const rows = JSON.parse(
    sql(`select coalesce(json_object_agg(tenant_id::text, value), '{}'::json)
           from tenant.storage_state where key = 'records'`),
  );
  return Object.fromEntries(ids.map((id) => [id, rows[id] ?? fallback]));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The live rows of `tenant.records_v2` of the records the load saw, read as the migrator with the
 * tenant set: a Map of `<tenantId> <id>` to `{ version, values }` (`data || data_long`).
 */
function liveRows(known) {
  const rows = new Map();
  const byTenant = new Map();
  for (const k of known) {
    if (!UUID.test(k.tenantId) || !UUID.test(k.id)) continue;
    if (!byTenant.has(k.tenantId)) byTenant.set(k.tenantId, []);
    byTenant.get(k.tenantId).push(k.id);
  }
  for (const [tenantId, ids] of byTenant) {
    for (let i = 0; i < ids.length; i += 200) {
      const list = ids
        .slice(i, i + 200)
        .map(literal)
        .join(', ');
      const out = asMigrator(`begin;
        set local app.tenant_id = ${literal(tenantId)};
        select coalesce(json_agg(json_build_object(
            'id', id::text, 'version', version, 'values', data || data_long)), '[]'::json)
          from tenant.records_v2
         where tenant_id = ${literal(tenantId)}::uuid and deleted_at is null
           and id = any(array[${list}]::uuid[]);
        commit;`);
      for (const r of JSON.parse(out)) {
        rows.set(`${tenantId} ${r.id}`, { version: r.version, values: r.values });
      }
    }
  }
  return rows;
}

/** The main script of a build's start page (its name changes with the build id). */
function mainScriptOf(html) {
  return html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1] ?? null;
}

/** Steps 3 and 6: the browser session; `before` runs on A, `after` on B. */
async function browserSession() {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const context = await browser.newContext({ baseURL: `http://${HOST}` });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  const inPage = (path, body) =>
    page.evaluate(
      async ({ path, body }) => {
        const res = await fetch(path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: body === undefined ? {} : { 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const text = await res.text();
        return { status: res.status, body: text ? JSON.parse(text) : null };
      },
      { path, body },
    );

  // Sign in from the page, so the session cookie is the browser's.
  await page.goto('/api/health');
  const before = inboxFor(INBOX, BROWSER_USER).length;
  const sent = await inPage('/api/auth/email-otp/send-verification-otp', {
    email: BROWSER_USER,
    type: 'sign-in',
  });
  if (sent.status !== 200)
    throw new Error(`browser sign-in: sending a code answered ${sent.status}`);
  const otp = await codeFor(INBOX, BROWSER_USER, before);
  const verified = await inPage('/api/auth/sign-in/email-otp', { email: BROWSER_USER, otp });
  if (verified.status !== 200) throw new Error(`browser sign-in answered ${verified.status}`);
  const resolved = await inPage('/api/rpc/config/resolved', { json: {} });
  const config = resolved.body.json.config;
  const pageId = (key) => config.pages.find((p) => p.key === key)?.id;
  const task = config.recordTypes.find((t) => t.key === 'task');
  const titleField = task.fields.find((f) => f.key === 'title').id;
  const dashboard = pageId('dashboard');
  const boardPage = pageId('deals_board');

  // Build A: the dashboard only, and the service worker in control with build A's files.
  await page.goto(`/p/${dashboard}`);
  await page.getByRole('heading', { level: 1, name: 'Dashboard' }).waitFor();
  await page.locator('[data-slot="list-block"] [data-row-id]').first().waitFor();
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, {
    timeout: 60_000,
  });
  await page.evaluate(() => {
    window.__rehearsalDocument = 'opened on build A';
  });
  const scriptA = await page.evaluate(
    () => document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null,
  );
  log(`browser: dashboard open on build A (${scriptA}) at ${since()}`);

  return {
    scriptA,
    /** Step 6, after the switch: edit a record, then open the deals board. */
    async after() {
      const result = { edited: false, board: false, sameDocument: false, errors };
      try {
        // A task of "My open tasks": its detail in the drawer, then the form, then save.
        const row = page.locator('[data-slot="list-block"] [data-row-id]').first();
        const taskId = await row.getAttribute('data-row-id');
        await row.click();
        const drawer = page.locator('[data-slot="drawer-page"]');
        await drawer.getByRole('button', { name: 'Edit' }).click();
        const form = drawer.locator('[data-slot="form-block"]');
        const input = form.locator(`[data-field="${titleField}"]`).locator('input');
        await input.waitFor();
        const title = `Rehearsal edit ${Date.now()}`;
        await input.fill(title);
        await form.getByRole('button', { name: 'Save' }).click();
        // Saved: the form says so, or the drawer goes back to the detail with the new title.
        await page
          .locator(
            `[data-slot="form-saved"], [data-slot="drawer-page"] [data-slot="detail-block"]:has-text("${title}")`,
          )
          .first()
          .waitFor();
        const stored = await inPage('/api/rpc/records/get', {
          json: { typeId: task.id, id: taskId },
        });
        result.edited = stored.status === 200 && stored.body.json.values[titleField] === title;
        if (!result.edited) throw new Error(`the edit was not stored (${stored.status})`);
        log(`browser: record edited on the old session at ${since()}`);
        await page.keyboard.press('Escape');
        await drawer.waitFor({ state: 'detached', timeout: 10_000 });

        // The deals board through the sidebar: a block this page had not loaded.
        const sidebar = page.locator('[data-slot="sidebar"]').first();
        const link = sidebar.locator(`a[href="/p/${boardPage}"]`);
        for (const group of ['Sales', 'Deals']) {
          if (await link.isVisible()) break;
          await sidebar.getByText(group, { exact: true }).first().click();
        }
        await link.click();
        await page
          .getByRole('main')
          .locator('[data-slot="board-block"] [data-slot="board-column"]')
          .first()
          .waitFor();
        result.board = true;
        log(`browser: deals board open on the old session at ${since()}`);
      } catch (error) {
        result.error = error instanceof Error ? error.message.split('\n')[0] : String(error);
        await page.screenshot({ path: join(WORK, 'old-session.png') }).catch(() => {});
      }
      result.sameDocument = await page
        .evaluate(() => window.__rehearsalDocument === 'opened on build A')
        .catch(() => false);
      result.script = await page
        .evaluate(() => document.querySelector('script[type="module"][src]')?.getAttribute('src'))
        .catch(() => null);
      result.refreshPrompt = await page
        .getByText(/refresh|reload/i)
        .count()
        .catch(() => 0);
      return result;
    },
    close: () => browser.close(),
  };
}

/**
 * Step 1 from the seed on: the tenants in the old form with pre-T03 records, the overrides
 * published and the online steps of earlier releases done, all with the code in `prior`. Resolves
 * to the rows `makePreT03` removed.
 */
function seedReleaseBefore(prior) {
  run('pnpm', ['seed', '--target', 'rehearsal', '--storage', '1'], {}, prior);
  const preT03 = makePreT03();
  log(
    `pre-T03 data: ${preT03.versions} history and ${preT03.links} link rows of the seeded records removed`,
  );
  run(
    'pnpm',
    ['exec', 'tsx', 'tools/rehearse/overrides.ts', '--publish', '--target', 'rehearsal'],
    {},
    prior,
  );
  run(
    'pnpm',
    ['exec', 'tsx', 'tools/rehearse/online-earlier.ts', '--target', 'rehearsal'],
    {},
    prior,
  );
  {
    const rows = readOnlineSteps(DATABASE);
    const earlier = earlierSteps(rows.map((r) => r.id));
    const problems = onlineProblems(rows, earlier);
    if (problems.length > 0) {
      throw new Error(
        `the online steps of earlier releases did not finish: ${problems.join('; ')}`,
      );
    }
    if (rows.some((r) => !earlier.includes(r.id))) {
      throw new Error('a step of this release ran before the load');
    }
  }
  return preT03;
}

/**
 * Deletes the default legal entities the seed's provisioning made, and says how many went. When the
 * release before has `tenant.legal_entities`, its seed provisions every tenant's default entity:
 * without them step 1415 does real work under load. Only this rehearsal database's rows, as the
 * superuser. When it has not (hold mode: migrations 1410 to 1412 come in step 4), the tenants have
 * no default entity and there is nothing to delete; the check before step 6 proves either way that
 * every active tenant lacks one. Not in `--archive`, which runs no online step.
 */
function deleteSeededEntities() {
  let entitiesDeleted = 0;
  if (sql(`select to_regclass('tenant.legal_entities') is not null`) === 't') {
    entitiesDeleted = Number(
      sql('with gone as (delete from tenant.legal_entities returning 1) select count(*) from gone'),
    );
    log(`deleted the ${entitiesDeleted} seeded legal entity row(s) for step 1415`);
  } else {
    log(
      'the release before has no tenant.legal_entities: no default entity to delete for step 1415',
    );
  }
  return entitiesDeleted;
}

async function rehearse() {
  const ids = { A: buildId({}), B: '' };
  log(`build A has id ${ids.A}`);

  // 1. The database, build A, its API and the proxy. Hold mode: all of it from `main`'s tree.
  await freePorts([PORT, API_PORT.A, API_PORT.B]);
  run(process.execPath, [join(root, 'tools/db/ensure.mjs')]);
  const hold = SPLIT || ARCHIVE ? { base: null, files: [] } : heldMigrations();
  const prior = hold.files.length > 0 ? prepareBase(hold.base) : root;
  if (hold.files.length > 0) {
    log(
      `hold mode: ${hold.files.length} migration file(s) main does not have wait for step 4 ` +
        `(${hold.files.map(ledgerName).join(', ')}); the release before is main at ${hold.base}`,
    );
  }
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  run('pnpm', ['db:migrate', '--target', 'rehearsal'], {}, prior);
  {
    const early = appliedOf(hold.files);
    if (early.length > 0) throw new Error(`held migrations applied in step 1: ${early.join(', ')}`);
  }
  if (SPLIT) {
    asMigrator(
      `update storage.defaults set value = 'legacy', updated_at = now() where key = 'records'`,
    );
    const value = sql(`select value from storage.defaults where key = 'records'`);
    if (value !== 'legacy') throw new Error(`storage.defaults says "${value}", not legacy`);
    log('records default set to legacy before the seed');
  }
  if (LOGS) {
    asMigrator(
      `update lifecycle.settings set value = 'legacy', updated_at = now() where key = 'logs'`,
    );
    const value = sql(`select value from lifecycle.settings where key = 'logs'`);
    if (value !== 'legacy') throw new Error(`the logs flag says "${value}", not legacy`);
    log('logs flag set to legacy before the seed');
  }
  const archive = ARCHIVE ? await prepareArchive() : null;
  const preT03 = ARCHIVE ? null : seedReleaseBefore(prior);
  const entitiesDeleted = ARCHIVE ? 0 : deleteSeededEntities();
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(INBOX, { recursive: true });

  run(
    process.execPath,
    ['tools/rehearse/build.mjs', '--out', join(WORK, 'A')],
    { BUILD_ID: ids.A },
    prior,
  );
  const apiA = startApi('A', ids.A, prior);
  const workerA = startJobWorker('A', ids.A, prior);
  const apiReader = ARCHIVE ? startApi('B', ids.A, prior) : null;
  await apiReady('A');
  if (apiReader) await apiReady('B');
  await firstBeat('A', ids.A);
  log(`worker A (build ${ids.A}) beats at ${since()}`);
  const proxy = await startProxy();
  await proxy.ask({ type: 'use', build: { name: 'A', dir: join(WORK, 'A'), apiPort: API_PORT.A } });
  log(`build A serves on ${PORT} at ${since()}`);

  if (ARCHIVE) await firstSchedulesDone();

  // 2. The load.
  const loadSince = dbNow();
  const load = await startLoad();
  log(`load running at ${RATE} requests per second at ${since()}`);

  if (ARCHIVE) {
    return archiveUnderLoad({ archive, load, proxy, apis: [apiA, apiReader], worker: workerA });
  }

  // 3. The browser session on build A.
  const session = await browserSession();

  // 4. The rehearsal migration, under load.
  load.phase('switch');
  const t4 = Date.now();
  run('pnpm', ['db:migrate', '--target', 'rehearsal', '--extra', `tenant=${MIGRATION}`]);
  const migrationMs = Date.now() - t4;
  log(`migration applied in ${migrationMs} ms at ${since()}`);
  if (hold.files.length > 0) {
    const applied = appliedOf(hold.files);
    const missing = hold.files.map(ledgerName).filter((f) => !applied.includes(f));
    if (missing.length > 0) throw new Error(`held migrations not applied in step 4: ${missing}`);
    log(`held migrations applied under load: ${applied.join(', ')}`);
  }

  // 5. Build B, its API, the switch, A stops after its open requests.
  ids.B = nextBuildId(ids.A);
  log(`build B has id ${ids.B}`);
  run(process.execPath, ['tools/rehearse/build.mjs', '--out', join(WORK, 'B')], {
    BUILD_ID: ids.B,
  });
  const apiB = startApi('B', ids.B);
  const workerB = startJobWorker('B', ids.B);
  await apiReady('B');
  const beatB = await firstBeat('B', ids.B);
  log(`worker B (build ${ids.B}) first heartbeat at ${beatB}, before the switch, at ${since()}`);
  await proxy.ask({ type: 'use', build: { name: 'B', dir: join(WORK, 'B'), apiPort: API_PORT.B } });
  const switchedAt = load.state.total;
  const openOnA = (await proxy.ask({ type: 'inFlight', name: 'A' })).inFlight;
  log(`switched to build B at ${since()} (${openOnA} request(s) open on A)`);
  apiA.kill('SIGTERM');
  const t5 = Date.now();
  const codeA = await exited(apiA);
  const drainMs = Date.now() - t5;
  log(`API A stopped (exit ${codeA}) after ${drainMs} ms`);
  const stoppedA = await stopJobWorker('A', workerA);
  const stopA = dbNow();
  const page = await hostRequest(PORT, HOST, '/');
  const scriptB = mainScriptOf(page.text);

  // --logs: the audit rows readers see before the switch, kept to be found again after it.
  const logsTenants = LOGS ? loadTenants() : null;
  if (LOGS) {
    const kept = sql(snapshotSql(Object.values(logsTenants)))
      .split('\n')
      .pop();
    log(`${kept} audit row(s) of the load's tenants kept before the switch at ${since()}`);
  }

  // 6. The online steps, while the load runs on build B. Every active tenant lacks its default
  // entity until step 1415 makes it (`tenant.legal_entities` exists from step 4 at the latest).
  const entitiesBefore = defaultEntities();
  {
    const wrong = defaultEntityProblems(
      'before',
      entitiesBefore.active,
      entitiesBefore.withDefault,
    );
    if (wrong.length > 0)
      throw new Error(`step 1415 would have nothing to do: ${wrong.join('; ')}`);
  }
  load.phase('online');
  const t6 = Date.now();
  const totalBeforeOnline = load.state.total;
  // --split: the same command as a child whose `records-split:` lines mark each tenant's flip.
  let online = null;
  if (SPLIT) {
    online = await runOnline(load);
    log(
      `db:online moved ${online.tenants.length} tenant(s) in ${Date.now() - t6} ms at ${since()} ` +
        `(last flip after ${online.flipTotal ?? '?'} requests)`,
    );
  } else {
    await runAsync('pnpm', ['db:online', '--target', 'rehearsal']);
  }
  const problems = onlineProblems(readOnlineSteps(DATABASE));
  if (problems.length > 0) {
    throw new Error(`the online steps did not finish every tenant: ${problems.join('; ')}`);
  }
  const entitiesAfter = defaultEntities();
  {
    const wrong = defaultEntityProblems('after', entitiesAfter.active, entitiesAfter.withDefault);
    if (wrong.length > 0) throw new Error(wrong.join('; '));
  }
  const entitiesMade = entitiesAfter.withDefault.length - entitiesBefore.withDefault.length;
  log(
    `step 1415 made ${entitiesMade} default entit${entitiesMade === 1 ? 'y' : 'ies'} under load ` +
      `(${entitiesBefore.active.length} active tenant(s) had none before it)`,
  );
  for (const check of ['rows', 'patches']) {
    await runAsync('pnpm', [
      'exec',
      'tsx',
      'tools/config/storage.ts',
      '--check',
      check,
      '--target',
      'rehearsal',
    ]);
  }
  await runAsync('pnpm', [
    'exec',
    'tsx',
    'tools/rehearse/overrides.ts',
    '--verify',
    '--target',
    'rehearsal',
  ]);
  const onlineMs = Date.now() - t6;
  load.phase('after');
  const duringOnline = load.state.total - totalBeforeOnline;
  const onlineRowsAfter = onlineRows();
  log(
    `online steps ${REQUIRED_STEPS.join(', ')} ran in ${onlineMs} ms under load (${duringOnline} request(s) meanwhile) at ${since()}: ` +
      Object.entries(onlineRowsAfter)
        .map(([step, n]) => `${step} ${n} rows`)
        .join(', '),
  );

  // 7. The old browser session.
  const old = await session.after();
  await session.close();
  const oldSession = old.edited && old.board && old.sameDocument && old.script === session.scriptA;

  // 8. The load stops after at least MIN_REQUESTS requests (--split: also at least 1,000 after
  // the last flip, and answers for more records than KS1 compares at least).
  await waitFor(
    'the load',
    async () =>
      load.state.total >= MIN_REQUESTS + RATE &&
      (!SPLIT ||
        (load.state.total - (online.flipTotal ?? load.state.total) >= KS1.minAfterFlip + RATE &&
          load.state.seen >= KS1.minCompared + SEEN_MARGIN)),
    30 * 60_000,
  );
  const stats = await load.stop();
  const t8 = Date.now();
  const left = await settled();
  const settleMs = Date.now() - t8;
  const counts = JSON.parse(sql(jobCountsSql({ since: loadSince, beatB, stopA })));
  const jobs = { ...jobsOf(counts), settleMs, left };
  log(
    `jobs: ${jobs.events} events, ${jobs.lost} lost, ${jobs.twice} run twice (queue empty after ` +
      `${settleMs} ms); record.created while both workers ran: ${jobs.created.bothAlive}, ` +
      `${jobs.created.bothAliveReachedB} reached rehearsal.probe.b`,
  );
  const logsCounts = LOGS
    ? JSON.parse(
        sql(
          logsCountSql({
            tenantIds: Object.values(logsTenants),
            emails: LOAD_USERS.map((u) => u.email),
            since: loadSince,
          }),
        ),
      )
    : null;
  await stopJobWorker('B', workerB);
  apiB.kill('SIGTERM');
  await exited(apiB);
  proxy.child.kill('SIGTERM');
  await exited(proxy.child);

  const result = {
    failed: stats.failed,
    total: stats.total,
    oldSession,
    rate: RATE,
    seconds: Math.round(stats.seconds),
    latencyMs: stats.latencyMs,
    latencyBy: stats.latencyBy,
    byBuild: stats.byBuild,
    byOp: stats.byOp,
    beforeSwitch: switchedAt,
    openOnAAtSwitch: openOnA,
    drainMs,
    migrationMs,
    held: { base: hold.base, files: hold.files.map(ledgerName) },
    online: {
      ms: onlineMs,
      requests: duringOnline,
      steps: REQUIRED_STEPS,
      rows: onlineRowsAfter,
      preT03,
      entitiesDeleted,
      entitiesMade,
    },
    builds: { A: ids.A, B: ids.B },
    jobs,
    workers: { beatB, stopA, stopAMs: stoppedA.ms },
    scripts: { A: session.scriptA, B: scriptB },
    old,
    failures: stats.failures.slice(0, 10),
  };
  if (scriptB === session.scriptA) log('warning: build B has the same start script as build A');
  log(
    `totals: ${stats.total} requests, ${stats.failed} failed (${RATE}/s over ${result.seconds} s; ` +
      `A ${stats.byBuild.A ?? 0}, B ${stats.byBuild.B ?? 0}); old session ${oldSession ? 'worked' : 'FAILED'}`,
  );
  for (const f of stats.failures.slice(0, 10)) log(`failed: ${JSON.stringify(f)}`);
  console.log(`K4_RESULT ${JSON.stringify(result)}`);
  if (SPLIT) return splitResult(stats, online);
  if (LOGS)
    return logsResult({ stats, jobs, duringOnline, tenants: logsTenants, counts: logsCounts });
  return 0;
}

/** --logs: the tenant id of each host the load uses (`LOAD_USERS`). */
function loadTenants() {
  const out = {};
  for (const host of new Set(LOAD_USERS.map((u) => u.host))) {
    const sub = host.split('.')[0];
    const id = sql(`select id::text from platform.tenants where subdomain = ${literal(sub)}`);
    if (!UUID.test(id)) throw new Error(`no tenant for ${host}`);
    out[host] = id;
  }
  return out;
}

const AUDIT_HASH = `md5(row(${AUDIT_COLUMNS})::text)`;
const uuids = (ids) => `array[${ids.map(literal).join(', ')}]::uuid[]`;

/**
 * --logs, before the switch: table `kl1.before` (made again) with `tenant_id`, `id` and the hash
 * of the columns of every audit row readers see (both tables, a copied row once) of `tenantIds`.
 * The last statement prints how many rows it kept.
 */
export function snapshotSql(tenantIds) {
  return `create schema if not exists kl1;
    drop table if exists kl1.before;
    create table kl1.before as
      select tenant_id, id, ${AUDIT_HASH} as h from ${AUDIT_ALL} src
       where tenant_id = any(${uuids(tenantIds)});
    select count(*) from kl1.before;`;
}

const TWIN = `tenant.audit_log o join tenant.audit_log_v2 v on v.tenant_id = o.tenant_id and v.id = o.id`;
const ROW_O = `row(${AUDIT_COLUMNS.split(', ')
  .map((c) => `o.${c}`)
  .join(', ')})`;
const ROW_V = `row(${AUDIT_COLUMNS.split(', ')
  .map((c) => `v.${c}`)
  .join(', ')})`;

/**
 * --logs, after the load: one JSON object keyed by tenant id with the counts `kl1Tenant` of
 * tools/rehearse/lib.mjs judges: `before` (rows kept by `snapshotSql`), `beforeLost` (of them,
 * gone or changed in the readers' source), `found` (audit rows of a record save by the load's
 * users, `emails`, since `since`), `duplicateIds`, `equalTwins` and `differentTwins` (old rows
 * beside a twin in the new table), `oldLeft` and `v2Rows`.
 */
export function logsCountSql({ tenantIds, emails, since }) {
  const list = emails.map((e) => literal(e.toLowerCase())).join(', ');
  const actions = SAVE_ACTIONS.map(literal).join(', ');
  return `with users as (select id::text as id from auth."user" where lower(email) in (${list})),
  src as (
    select tenant_id, id, ${AUDIT_HASH} as h, action, actor_user_id, at from ${AUDIT_ALL} src
     where tenant_id = any(${uuids(tenantIds)})
  )
  select coalesce(json_object_agg(t.tid::text, json_build_object(
    'before', (select count(*) from kl1.before b where b.tenant_id = t.tid),
    'beforeLost', (select count(*) from kl1.before b where b.tenant_id = t.tid
      and not exists (select from src s where s.tenant_id = b.tenant_id and s.id = b.id and s.h = b.h)),
    'found', (select count(*) from src s where s.tenant_id = t.tid and s.action in (${actions})
      and s.actor_user_id::text in (select id from users) and s.at >= ${literal(since)}::timestamptz),
    'duplicateIds', (select count(*) - count(distinct id) from src s where s.tenant_id = t.tid),
    'equalTwins', (select count(*) from ${TWIN} where o.tenant_id = t.tid
      and ${ROW_O} is not distinct from ${ROW_V}),
    'differentTwins', (select count(*) from ${TWIN} where o.tenant_id = t.tid
      and ${ROW_O} is distinct from ${ROW_V}),
    'oldLeft', (select count(*) from tenant.audit_log o where o.tenant_id = t.tid),
    'v2Rows', (select count(*) from tenant.audit_log_v2 v where v.tenant_id = t.tid))), '{}')::text
  from unnest(${uuids(tenantIds)}) as t(tid)`;
}

/** --logs: the `KL1_RESULT` line; resolves to the exit code (0 when every KL1 target is met). */
function logsResult({ stats, jobs, duringOnline, tenants, counts }) {
  const state = JSON.parse(
    sql(
      `select coalesce((select state::text from meta.online_steps where id = ${literal(LOGS_STEP)}), 'null')`,
    ),
  );
  const perTenant = {};
  for (const [host, id] of Object.entries(tenants)) {
    perTenant[id] = { host, ...kl1Tenant(counts[id] ?? {}, stats.writes?.[host]) };
  }
  const audit = kl1Totals(perTenant);
  const result = {
    requests: stats.total,
    failed: stats.failed,
    duringSwitch: duringOnline,
    audit,
    events: { events: jobs.events, lost: jobs.lost, twice: jobs.twice },
    mismatched: Number.isInteger(state?.mismatched) ? state.mismatched : null,
    copied: Number.isInteger(state?.copied) ? state.copied : null,
    deleted: Number.isInteger(state?.deleted) ? state.deleted : null,
    flag: sql(`select value from lifecycle.settings where key = 'logs'`),
    tenants: perTenant,
  };
  const verdict = kl1Verdict(result);
  console.log(`KL1_RESULT ${JSON.stringify(result)}`);
  log(`KL1: target ${verdict.pass ? 'met' : `missed (${verdict.reasons.join('; ')})`}`);
  return verdict.pass ? 0 : 1;
}

/** --archive: the audit rows of extra tenant n (from 1), 1 to 50, as `archiveRowsSql` writes them. */
export const archiveRows = (n) => 1 + ((n * 37) % 50);

/**
 * --archive: the tenants `ids` (n counts them from 1) as platform rows, active, on database `main`,
 * made with INSERT ... SELECT as tools/perf/fleet-seed.ts does.
 */
export function archiveTenantsSql(ids, from) {
  return `insert into platform.tenants
       (id, name, subdomain, status, region, database_id, plan_key, created_at)
     select (${uuids(ids)})[s.n], 'Archive ' || s.n, 'archive-' || lpad(s.n::text, 5, '0'),
            'active', d.region, d.id, (select min(key) from platform.plans),
            ${literal(`${from}T00:00:00Z`)}::timestamptz
       from generate_series(1, ${ids.length}) as s(n)
      cross join (select id, region from platform.databases where id = 'main') d;
    insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
     select 'archive-' || lpad(s.n::text, 5, '0') || '.localhost', (${uuids(ids)})[s.n],
            'subdomain', 'active', now()
       from generate_series(1, ${ids.length}) as s(n);`;
}

/**
 * --archive: 1 to 50 audit rows for each tenant of `ids`, written tenant by tenant with the tenant
 * set, at times spread over the first 27 days of the month that begins `from`. Each id is a UUID
 * version 7 of its row's time: `uuid7_floor` with random bits below the time.
 */
export function archiveRowsSql(ids, from) {
  return `do $plant$
    declare
      ids uuid[] := ${uuids(ids)};
    begin
      for n in 1..array_length(ids, 1) loop
        perform set_config('app.tenant_id', ids[n]::text, true);
        insert into tenant.audit_log_v2
          (tenant_id, id, at, action, object_kind, object_id, detail)
        select ids[n],
               (substr(tenant_fn.uuid7_floor(t.at)::text, 1, 14) || '7' ||
                substr(gen_random_uuid()::text, 16))::uuid,
               t.at, 'record.update', 'record', gen_random_uuid()::text,
               jsonb_build_object('n', g, 'typeId', gen_random_uuid(), 'version', g)
          from generate_series(1, 1 + (n * 37) % 50) as g
         cross join lateral (
           select '${from}T00:00:00Z'::timestamptz
                  + ((g * 45007 + n * 7919) % (27 * 86400)) * interval '1 second'
                  + (g * 13 % 1000) * interval '1 millisecond' as at) t;
      end loop;
    end $plant$`;
}

/**
 * --archive: the tenant whose own log is read during the drop, and its member who may: one that the
 * load leaves alone. Its rows are archived like those of the others and are no part of what is
 * planted, counted and compared.
 */
const ARCHIVE_READER = {
  subdomain: 'gallery',
  email: 'admin@gallery.test',
  host: `gallery.localhost:${PORT}`,
};

/** --archive: switches the audit log on for the tenant ARCHIVE_READER; its id. */
function readerTenant() {
  const id = sql(
    `select id::text from platform.tenants where subdomain = ${literal(ARCHIVE_READER.subdomain)}`,
  );
  if (!id) throw new Error(`the seed made no tenant ${ARCHIVE_READER.subdomain}`);
  asMigrator(
    `insert into platform.tenant_overrides (tenant_id, features)
     values (${literal(id)}::uuid, '{"audit.log": true}'::jsonb)
     on conflict (tenant_id) do update
       set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
  );
  return id;
}

/** The hash of a tenant's row ids, as `plantedIn` makes it in the database. */
const idsHash = (ids) =>
  createHash('md5')
    .update([...ids].sort().join(','))
    .digest('hex');

/** --archive: `{ tenantId, rows, ids }` per tenant with rows in a part of the audit log. */
function plantedIn(part) {
  return sql(
    `select tenant_id::text || ' ' || count(*) || ' ' ||
            md5(string_agg(id::text, ',' order by id::text collate "C"))
       from ${part} group by tenant_id order by tenant_id`,
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [tenantId, rows, ids] = line.split(' ');
      return { tenantId, rows: Number(rows), ids };
    });
}

/** --archive: every part of every dated table, with its bounds and rows (`changedParts`). */
function partsNow() {
  const parts = JSON.parse(
    sql(
      `select coalesce(json_agg(json_build_object('part', i.inhrelid::regclass::text,
                'bounds', pg_get_expr(c.relpartbound, c.oid),
                'closed', coalesce(tenant_fn.uuid7_time(substring(pg_get_expr(c.relpartbound, c.oid),
                            'TO [(]''([0-9a-f-]+)''[)]')::uuid) <= now(), false))
                order by i.inhrelid::regclass::text), '[]')
         from lifecycle.dated_tables d
         join pg_inherits i on i.inhparent = to_regclass(d.parent)
         join pg_class c on c.oid = i.inhrelid`,
    ),
  );
  const counts = parts.map(
    (p) => `select ${literal(p.part)} as part, count(*) as n from ${p.part}`,
  );
  const rows = JSON.parse(
    sql(`select json_object_agg(part, n) from (${counts.join(' union all ')}) c`),
  );
  return parts.map((p) => ({ ...p, rows: rows[p.part] }));
}

/**
 * --archive, before the load: the seed, the parts from the old month on (`pnpm db:parts`, so the
 * rows land in the month's own part), the tenants and their rows. Resolves to what the check at
 * the end needs: the product's functions, the month, the rows planted per tenant, those of the
 * tenant whose log is read (`ownRows`) and the parts.
 */
async function prepareArchive() {
  const product = await loadProduct();
  run('pnpm', ['seed', '--target', 'rehearsal']);
  const flag = sql(`select value from lifecycle.settings where key = 'logs'`);
  if (flag !== 'v2') throw new Error(`the logs flag says "${flag}", not v2`);
  const month = archiveMonth(new Date(1000 * Number(sql('select extract(epoch from now())'))));
  run('pnpm', ['db:parts', '--target', 'rehearsal', '--from', month.from]);
  const ids = Array.from({ length: KL5.tenants }, () => product.newId());
  asMigrator(archiveTenantsSql(ids, month.from));
  asMigrator(archiveRowsSql(ids, month.from));
  const planted = plantedIn(month.part);
  const rows = planted.reduce((n, p) => n + p.rows, 0);
  const want = ids.reduce((sum, _, i) => sum + archiveRows(i + 1), 0);
  if (planted.length !== ids.length || rows !== want) {
    throw new Error(`${month.part} holds ${rows} rows of ${planted.length} tenants, not ${want}`);
  }
  const readerId = readerTenant();
  asMigrator(archiveRowsSql([readerId], month.from));
  const ownRows = plantedIn(month.part).filter((p) => p.tenantId === readerId);
  if (ownRows.length !== 1) throw new Error(`no row of ${month.part} is the reader's`);
  log(`${rows} audit rows of ${planted.length} tenants planted in ${month.part} at ${since()}`);
  return { product, month, planted, ownRows, parts: partsNow() };
}

/**
 * --archive: the lifecycle tick of the product in this process, on the rehearsal
 * database and the ops store OPS. Every database URL of the shell leaves the process first
 * (`rehearsalEnv`), and its bucket and Neon key are never used.
 */
async function loadProduct() {
  for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name];
  Object.assign(process.env, env, { OPS_DIR: OPS, OPS_S3_BUCKET: '', NEON_API_KEY: '' });
  const { tsImport } = await import('tsx/esm/api');
  const options = {
    parentURL: import.meta.url,
    tsconfig: join(root, 'tools', 'dev', 'tsconfig.json'),
  };
  const { newId } = await tsImport('../../packages/db/src/id.ts', options);
  const { runLifecycleTick } = await tsImport('../../packages/server-admin/src/index.ts', options);
  return { newId, runLifecycleTick };
}

/**
 * --archive: signs the admin of ARCHIVE_READER in on API B, which serves nobody else: what a request
 * waits for is then the database, not the load's own API process.
 */
async function archiveReader(month) {
  const { email, host } = ARCHIVE_READER;
  const session = await apiSession(API_PORT.B, host, email, INBOX);
  const from = new Date(`${month.from}T00:00:00Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1) - 1);
  const window = { from: from.toISOString(), to: to.toISOString() };
  /** One request `audit.list` for the month: `{ status, items }`. */
  return async () => {
    const { status, data } = await session.call('audit.list', { ...window, limit: 50 });
    return { status, items: status === 200 ? data.items : null };
  };
}

/**
 * --archive: waits until the worker has done the jobs of its first schedules. In a database built a
 * moment ago every schedule of every tenant is due at once (about 7,000 jobs), which a running
 * service never sees: they would keep the machine busy for minutes and the saves would wait for
 * them, not for the archive. The worker runs on, so the jobs of the load and later schedules stay.
 */
async function firstSchedulesDone() {
  const doneJobs = `select count(*) from pgboss.job where state = 'completed'`;
  await waitFor(
    'the first schedules of the worker',
    async () => {
      const { pointers, jobs } = pending();
      return pointers + jobs === 0 && Number(sql(doneJobs)) >= KL5.tenants;
    },
    10 * 60_000,
  );
  log(`the worker has done ${sql(doneJobs)} jobs of its first schedules at ${since()}`);
}

/** --archive: the archive run of a part: `{ state, expected, error }`; null before it is made. */
function archiveRun(part) {
  return JSON.parse(
    sql(
      `select coalesce((select json_build_object('state', state, 'expected', expected,
                                                 'error', error_code)
                          from platform.archive_runs
                         where database_id = 'main' and part = ${literal(part)}), 'null')`,
    ),
  );
}

/**
 * --archive: ticks as the cron route runs them, each on a clock an hour after the one before (so
 * the hourly parts run every time), until the run of `part` is `copied`. Resolves to their number.
 */
async function tickUntilCopied(product, part) {
  const base = Date.now();
  for (let n = 1; n <= MAX_TICKS; n++) {
    const tick = await product.runLifecycleTick({
      budgetMs: TICK_BUDGET_MS,
      now: new Date(base + (n - 1) * 3_600_000),
    });
    log(`tick ${n}: ${JSON.stringify(tick.perTick.archiveSlice)} at ${since()}`);
    if (Object.keys(tick.errors).length > 0) {
      throw new Error(`lifecycle tick ${n} had errors: ${JSON.stringify(tick.errors)}`);
    }
    const state = archiveRun(part);
    if (state?.state === 'copied') return n;
    if (state?.state === 'failed') throw new Error(`the archive run failed: ${state.error}`);
  }
  throw new Error(`the archive run was not copied after ${MAX_TICKS} ticks`);
}

/**
 * --archive: requests of `audit.list` (`list`, of `archiveReader`) one after another until `stop()`,
 * which resolves to the longest, their number and the failed ones. One without an answer (`list`
 * rejects) is a failed one.
 */
export function readAuditLog(list) {
  let on = true;
  const out = { maxMs: 0, reads: 0, failed: 0 };
  const done = (async () => {
    while (on) {
      const t = performance.now();
      const { status } = await list().catch((error) => {
        log(`audit.list got no answer: ${error.message}`);
        return { status: 0 };
      });
      out.reads++;
      out.maxMs = Math.max(out.maxMs, Math.round(performance.now() - t));
      if (status !== 200) out.failed++;
      await sleep(5);
    }
    return out;
  })();
  return {
    stop() {
      on = false;
      return done;
    },
  };
}

/** --archive: every file of the ops store: `{ tenantId, name, rows, ids }` (`compareArchive`). */
export function archivedFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => {
      const path = join(f.parentPath, f.name).slice(dir.length + 1);
      const [top, tenantId, kind, ...rest] = path.split(sep);
      // Any other file of the store counts under its whole path, so it never matches a tenant.
      if (top !== 'retained' || kind !== 'audit' || rest.length !== 1 || !f.name.endsWith('.gz')) {
        return { tenantId: path, name: f.name, rows: 0, ids: '' };
      }
      const lines = gunzipSync(readFileSync(join(dir, path)))
        .toString('utf8')
        .split('\n');
      if (lines.pop() !== '') throw new Error(`${path} does not end with a line feed`);
      const rows = lines.map((l) => JSON.parse(l));
      const own = rows.every((r) => r.tenant_id === tenantId);
      return {
        tenantId,
        name: own ? f.name : `${f.name} with rows of another tenant`,
        rows: rows.length,
        ids: idsHash(rows.map((r) => r.id)),
      };
    });
}

/**
 * --archive: what is wrong with the file of the tenant whose log was read (`compareArchive` of it
 * alone), a line each. Who judges a run finds a wrong file by these words.
 */
export const readerFileLines = ({ mismatches }) =>
  mismatches.map((m) => `the file of the tenant that was read: ${m.reason}`);

/** --archive: the rows of `platform.retained_archives` (`compareArchive`). */
function registeredFiles() {
  return sql(
    `select tenant_id::text || ' ' || rows || ' ' || object_key from platform.retained_archives
      where removed_at is null order by object_key`,
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [tenantId, rows, key] = line.split(' ');
      const own = key.startsWith(`retained/${tenantId}/audit/`);
      return { tenantId, rows: Number(rows), name: own ? key.split('/').at(-1) : key };
    });
}

/**
 * --archive, once the load runs: the ticks, the drop, the rest of the load, the comparison and the
 * `KL5_RESULT` line; resolves to the exit code (0 when every KL5 target is met).
 */
async function archiveUnderLoad({ archive, load, proxy, apis, worker }) {
  const { product, month, planted, ownRows } = archive;
  await waitFor('the load', async () => load.state.total >= RATE * 5);

  // The old month is there for the tenant whose log is read.
  const list = await archiveReader(month);
  const first = await list();
  const old = (first.items ?? []).filter((i) => i.at.startsWith(month.from.slice(0, 7)));
  if (old.length === 0) {
    throw new Error(`audit.list answered ${first.status} without a row of ${month.from}`);
  }

  const before = load.state.total;
  const t1 = Date.now();
  const ticks = await tickUntilCopied(product, month.part);
  const archiveMs = Date.now() - t1;
  const duringArchive = load.state.total - before;
  log(`${month.part} copied by ${ticks} tick(s) in ${archiveMs} ms (${duringArchive} requests)`);

  const reader = readAuditLog(list);
  load.phase('drop');
  const t2 = Date.now();
  let reads;
  try {
    // It looks for the month's files where the ticks wrote them.
    await runAsync('pnpm', ['db:parts', '--target', 'rehearsal'], {
      OPS_DIR: OPS,
      OPS_S3_BUCKET: '',
    });
  } finally {
    load.phase('dropped');
    reads = await reader.stop();
  }
  const dropMs = Date.now() - t2;
  log(`db:parts ran in ${dropMs} ms under load at ${since()}`);

  await waitFor('the load', async () => load.state.total >= MIN_REQUESTS + RATE, 30 * 60_000);
  const stats = await load.stop();
  await stopJobWorker('A', worker);
  for (const child of [...apis, proxy.child]) {
    child.kill('SIGTERM');
    await exited(child);
  }

  const parts = partsNow();
  const archived = archiveRun(month.part);
  const files = archivedFiles(OPS);
  const registered = registeredFiles();
  const readerId = ownRows[0].tenantId;
  const { [readerId]: ownExpected, ...expected } = archived.expected;
  const { mismatches, ...comparison } = compareArchive({
    planted,
    files: files.filter((f) => f.tenantId !== readerId),
    expected,
    registered: registered.filter((f) => f.tenantId !== readerId),
    name: month.file,
  });
  // The tenant whose log was read, by the same rule: one file with its rows.
  const own = compareArchive({
    planted: ownRows,
    files: files.filter((f) => f.tenantId === readerId),
    expected: { [readerId]: ownExpected },
    registered: registered.filter((f) => f.tenantId === readerId),
    name: month.file,
  });
  const result = {
    requests: stats.total,
    failed: stats.failed,
    archiveMs,
    dropMs,
    saveMaxMsDuringDrop: stats.savesDuringDrop.max,
    auditReadMaxMsDuringDrop: reads.maxMs,
    ...comparison,
    part: month.part,
    state: archived.state,
    dropped: !parts.some((p) => p.part === month.part),
    changedParts: changedParts(archive.parts, parts, month.part),
    ticks,
    requestsDuringArchive: duringArchive,
    savesDuringDrop: stats.savesDuringDrop.count,
    saveP95MsDuringDrop: stats.savesDuringDrop.p95,
    auditReads: reads.reads,
    auditReadsFailed: reads.failed,
    ownMismatched: own.mismatched,
    rate: RATE,
    latencyMs: stats.latencyMs,
    writeLatencyMs: Object.fromEntries(
      ['create', 'update'].map((op) => [op, stats.latencyBy.phases.before.byOp[op] ?? null]),
    ),
  };
  for (const m of mismatches) log(`mismatch: ${JSON.stringify(m)}`);
  for (const f of stats.failures.slice(0, 10)) log(`failed: ${JSON.stringify(f)}`);
  const verdict = kl5Verdict(result);
  console.log(`KL5_RESULT ${JSON.stringify(result)}`);
  log(`KL5: target ${verdict.pass ? 'met' : `missed (${verdict.reasons.join('; ')})`}`);
  for (const line of readerFileLines(own)) log(line);
  return verdict.pass && own.mismatched === 0 ? 0 : 1;
}

/** --split: the comparison, the `KS1_RESULT` line and the log row; resolves to the exit code. */
function splitResult(stats, online) {
  const tenantOf = {};
  for (const host of new Set(stats.records.map((r) => r.host))) {
    const sub = host.split('.')[0];
    tenantOf[host] = sql(`select id::text from platform.tenants where subdomain = ${literal(sub)}`);
  }
  const known = stats.records.map((r) => ({ ...r, tenantId: tenantOf[r.host] }));
  const comparison = compareRecords(known, liveRows(known));
  const states = storageStates();
  const ids = Object.keys(states);
  const flipTotal = online.flipTotal;
  const result = {
    requests: stats.total,
    failed: stats.failed,
    afterFlip: flipTotal === null ? 0 : stats.total - flipTotal,
    repaired: online.tenants.reduce((n, t) => n + t.repaired, 0),
    tenants: ids.length,
    split: ids.filter((id) => states[id] === 'split').length,
    compared: comparison.compared,
    mismatched: comparison.mismatched,
    longestLockMs: online.tenants.reduce((n, t) => Math.max(n, t.lockMs), 0),
    moved: online.tenants.length,
    comparedByTenant: comparison.byTenant,
    wroteTo: [...new Set(Object.values(tenantOf))],
  };
  if (online.tenants.length === 0) result.longestLockMs = null;
  const verdict = ks1Verdict(result);
  for (const m of comparison.mismatches) log(`mismatch: ${JSON.stringify(m)}`);
  for (const [id, value] of Object.entries(states)) {
    if (value !== 'split') log(`tenant ${id} is ${value}, not split`);
  }
  console.log(`KS1_RESULT ${JSON.stringify(result)}`);
  const date = new Date().toISOString().slice(0, 10);
  const tag = stepTag(root, { K3_STEP: process.env.KS1_STEP });
  logRow(root, ks1Row(date, tag, result, verdict));
  log(`KS1: target ${verdict.pass ? 'met' : `missed (${verdict.reasons.join('; ')})`}`);
  return verdict.pass ? 0 : 1;
}

function stopAll() {
  for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // --archive leaves no folder behind: neither the builds and the inbox nor the ops store.
  const dropWork = () => rmSync(WORK, { recursive: true, force: true });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      stopAll();
      if (ARCHIVE) dropWork();
      process.exit(1);
    });
  }
  // Hold mode: `main`'s tree is only for this run.
  const dropBase = () => {
    rmSync(BASE_DIR, { recursive: true, force: true });
    if (ARCHIVE) dropWork();
  };
  rehearse().then(
    (code) => {
      dropBase();
      process.exit(code);
    },
    (error) => {
      console.error(`rehearse: ${error instanceof Error ? error.stack : error}`);
      stopAll();
      dropBase();
      process.exit(1);
    },
  );
}
