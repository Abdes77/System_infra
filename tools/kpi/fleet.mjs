// `pnpm kpi:fleet [--gate]`: the fleet KPIs of part 11 (docs/design/part-11.md section 9).
// KF1, the staff tenant list: the p95 of the first page, a search, a filtered next page and the
// next page of the list filtered by health (`health: 'watch'`) of `tenants.list`, at 5,000
// tenants (target: each at most 200 ms) and at 50,000 (recorded, no target). KF2, the health
// pass: at 5,000 tenants, how many ticks of one minute (8,000 ms budget each, the first one running
// the hourly isolation check) it takes until every active fleet tenant has a snapshot refreshed in
// this pass (target: at most 10, and no tick over its budget; tools/perf/fleet-tick-run.ts). It
// removes whatever an interrupted run left, seeds the fleet to each level (`pnpm perf:fleet-seed`,
// which also gives every fleet tenant a real published configuration and a health snapshot),
// times it and removes the fleet again, in a `finally` and on SIGTERM and SIGINT, so `erp_perf` is
// left as K3 found it (the `crm` template the seed publishes stays: a published template version
// is never deleted). Writes autobuild/kpi.json and a row of docs/KPI_LOG.md per KPI and exits 0
// once measured (with `--gate`, 1 when a target is missed); exits 1 and records nothing when a
// measurement cannot be trusted (a short page, a wrong total, too few runs, a plan that sorts
// every tenant; for KF2 too few tenants, a tick without a wall time or with another budget, no
// isolation tick, a part that failed, a tenant whose reads failed or whose configuration was not
// read).
import { spawn } from 'node:child_process';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const KF1_TARGET_MS = 200;
export const KF1_TARGET = 'p95 <= 200 ms at 5,000 tenants';
/** The level the target applies to, then the level that is only recorded. */
export const LEVELS = [5000, 50000];
export const MIN_RUNS = 40;
/** The index the first page of each sort must be read on at the last level. */
export const SORT_INDEXES = { created_desc: 'tenants_created_idx', name_asc: 'tenants_name_idx' };
const QUERY_NAMES = {
  first: 'first page',
  search: 'search',
  next: 'filtered next page',
  health: 'health next page',
};

/** KF2: the level it is measured at, the tick budget and clock step the harness must use. */
export const KF2_LEVEL = 5000;
export const KF2_BUDGET_MS = 8000;
export const KF2_STEP_MS = 60_000;
export const KF2_TARGET_TICKS = 10;
export const KF2_TARGET =
  'all 5,000 tenants refreshed within 10 ticks of one minute; no tick over its budget';

/** The fleet tenants, for the statements of the cleanup. */
const FLEET_IDS = `(select id from platform.tenants where subdomain like 'fleet-%')`;
/** The start of an interrupted KF2 run (its `kf2.run` cursor), or null when there was none. */
const KF2_FROM = `(select (cursor::jsonb ->> 'from')::timestamptz from platform.job_cursors
                    where name = 'kf2.run')`;

/**
 * Removes every fleet row: the seed's connection; what the KF2 harness wrote (the alerts and
 * isolation checks since its run began, its `kf2.*` cursors); the fleet's tenant rows (all rows of
 * the reference tenant, whose first version wrote an audit row, then the config store's rows of the
 * others); then the snapshots, usage, hostnames, tenants and plans. Run as the database superuser.
 * The audit row is looked for in both log tables (part 11: the flag `logs` decides which one a
 * save writes, and a fresh database writes `audit_log_v2`); the tools cannot import `logs.ts`.
 */
export const CLEANUP_SQL = `
  select pg_terminate_backend(pid) from pg_stat_activity
   where datname = 'erp_perf' and application_name = 'erp-fleet-seed' and pid <> pg_backend_pid();
  delete from platform.alerts where first_seen_at >= ${KF2_FROM};
  delete from platform.isolation_checks where checked_at >= ${KF2_FROM};
  delete from platform.job_cursors where name like 'kf2.%';
  select tenant_fn.purge_tenant(t.id) from platform.tenants t
   where t.subdomain like 'fleet-%'
     and (exists (select 1 from tenant.audit_log a where a.tenant_id = t.id)
          or exists (select 1 from tenant.audit_log_v2 a where a.tenant_id = t.id));
  delete from tenant.config_draft_entries where tenant_id in ${FLEET_IDS};
  delete from tenant.config_object_revs where tenant_id in ${FLEET_IDS};
  delete from tenant.config_versions where tenant_id in ${FLEET_IDS};
  delete from tenant.config_state where tenant_id in ${FLEET_IDS};
  delete from platform.tenant_health where tenant_id in ${FLEET_IDS};
  delete from platform.usage_daily
   where tenant_id in (select id from platform.tenants where subdomain like 'fleet-%');
  delete from platform.tenant_domains
   where tenant_id in (select id from platform.tenants where subdomain like 'fleet-%');
  delete from platform.tenants where subdomain like 'fleet-%';
  delete from platform.plans where key like 'fleet-%';`;

/** The harness's `KF1_RESULT {json}` line, or null when there is none or it is not one. */
export function parseResult(out) {
  const line = out.split('\n').find((l) => l.startsWith('KF1_RESULT '));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice('KF1_RESULT '.length));
    return r && typeof r === 'object' && r.queries ? r : null;
  } catch {
    return null;
  }
}

/**
 * Why the result of one level cannot be recorded, or null when it can. `explain` asks for the
 * plans: each sort's first page must be read on its index and sort no more than one page.
 */
export function refusal(r, { explain = false } = {}) {
  const at = `at ${r.level}`;
  const size = r.pageSize;
  if (r.tenants !== r.level) return `${at}: platform.tenants holds ${r.tenants} tenants`;
  const { first, search, next, health } = r.queries ?? {};
  if (!first || !search || !next || !health) return `${at}: a query is missing`;
  if (first.total !== r.tenants) {
    return `${at}: the first page says ${first.total} tenants, platform.tenants holds ${r.tenants}`;
  }
  if (first.rows !== Math.min(size, r.tenants)) return `${at}: the first page is short`;
  if (!(search.total > 0)) return `${at}: the search matched nothing`;
  if (search.rows !== Math.min(size, search.total)) return `${at}: the search page is short`;
  if (next.page1Rows !== size || next.rows !== size) {
    return `${at}: the filtered pages are not full (${next.page1Rows}, ${next.rows} of ${size})`;
  }
  if (health.page1Rows !== size || health.rows !== size) {
    return `${at}: the health pages are not full (${health.page1Rows}, ${health.rows} of ${size})`;
  }
  for (const [name, q] of Object.entries({ first, search, next, health })) {
    if (typeof q.p95Ms !== 'number' || !Number.isFinite(q.p95Ms)) return `${at}: ${name} untimed`;
    if (!(q.runs >= MIN_RUNS))
      return `${at}: ${name} timed ${q.runs} times, fewer than ${MIN_RUNS}`;
  }
  if (explain) {
    for (const [sort, index] of Object.entries(SORT_INDEXES)) {
      const plan = r.plans?.[sort];
      if (!plan) return `${at}: no plan for ${sort}`;
      if (plan.sortedRows > size + 1) {
        return `${at}: the ${sort} plan sorts ${plan.sortedRows} tenants instead of using ${index}`;
      }
      if (!plan.indexes.includes(index)) {
        return `${at}: the ${sort} plan reads ${plan.indexes.join(', ') || 'no index'}, not ${index}`;
      }
    }
  }
  return null;
}

const p95s = (r) =>
  Object.entries(QUERY_NAMES)
    .map(([key, name]) => `${name} ${r.queries[key].p95Ms} ms`)
    .join(', ');

/** The KF1 reading of the results by level: the largest p95 at 5,000 against 200 ms. */
export function fleetReading(results) {
  const [targetLevel, recordedLevel] = LEVELS;
  const atTarget = results.find((r) => r.level === targetLevel);
  const atRecorded = results.find((r) => r.level === recordedLevel);
  if (!atTarget || !atRecorded) throw new Error('a level was not measured');
  const value = Math.max(...Object.keys(QUERY_NAMES).map((k) => atTarget.queries[k].p95Ms));
  const pass = value <= KF1_TARGET_MS;
  const plans = atRecorded.plans
    ? `; plans at 50,000: ${Object.entries(SORT_INDEXES)
        .map(([sort]) => `${sort} on ${atRecorded.plans[sort].indexes.join('+')}`)
        .join(', ')}`
    : '';
  const detail = `p95 at 5,000: ${p95s(atTarget)}; at 50,000 (no target): ${p95s(atRecorded)}${plans}; search "${atTarget.queries.search.search}" matched ${atTarget.queries.search.total} at 5,000; page ${atTarget.pageSize}`;
  return { value, target: KF1_TARGET, pass, detail };
}

// ---- KF2 ----

/** The harness's `KF2_RESULT {json}` line, or null when there is none or it is not one. */
export function parseKf2Result(out) {
  const line = out.split('\n').find((l) => l.startsWith('KF2_RESULT '));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice('KF2_RESULT '.length));
    return r && typeof r === 'object' && Array.isArray(r.ticks) ? r : null;
  } catch {
    return null;
  }
}

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/**
 * Why the KF2 result cannot be recorded, or null when it can. `activeFleet` is the number of
 * active fleet tenants the database held before the harness ran.
 */
export function kf2Refusal(r, { activeFleet }) {
  const at = `KF2 at ${KF2_LEVEL}`;
  if (r.level !== KF2_LEVEL) return `${at}: platform.tenants holds ${r.level} tenants`;
  if (!(activeFleet > 0)) return `${at}: no active fleet tenant was counted`;
  if (!(r.tenants >= activeFleet)) {
    return `${at}: the harness followed ${r.tenants} tenants, the active fleet is ${activeFleet}`;
  }
  if (r.ticks.length === 0) return `${at}: no tick ran`;
  for (const [i, t] of r.ticks.entries()) {
    if (!finite(t?.wallMs)) return `${at}: tick ${i + 1} has no wall time`;
    if (t.budgetMs !== KF2_BUDGET_MS) {
      return `${at}: tick ${i + 1} had a budget of ${t.budgetMs} ms, not ${KF2_BUDGET_MS}`;
    }
    if (i > 0 && Date.parse(t.now) - Date.parse(r.ticks[i - 1].now) !== KF2_STEP_MS) {
      return `${at}: tick ${i + 1} is not one minute after tick ${i}`;
    }
    if (!Array.isArray(t.parts)) return `${at}: tick ${i + 1} names no parts`;
    if (t.unreadable > 0) return `${at}: tick ${i + 1} could not read ${t.unreadable} tenants`;
    // A part that threw did less than the product would: the tick's time says nothing.
    if (!Array.isArray(t.errors)) return `${at}: tick ${i + 1} reports no error list`;
    if (t.errors.length > 0)
      return `${at}: tick ${i + 1} had failed parts (${t.errors.join(', ')})`;
  }
  const isolation = r.ticks.find((t) => t.parts.includes('isolation'));
  if (!isolation || !r.isolation) return `${at}: no tick ran the isolation check`;
  if (!finite(r.isolation.probeMs)) return `${at}: the isolation check has no probe time`;
  if (r.ticksNeeded !== null && !(r.refreshed >= r.tenants)) {
    return `${at}: ${r.ticksNeeded} ticks said to be enough, ${r.refreshed} of ${r.tenants} refreshed`;
  }
  if (!(r.withConfig >= r.refreshed)) {
    return `${at}: ${r.refreshed - r.withConfig} refreshed tenants hold no configuration version`;
  }
  return null;
}

/** The KF2 reading: the ticks needed against 10, and every tick within its budget. */
export function kf2Reading(r) {
  const slowest = r.ticks.reduce((a, b) => (b.wallMs > a.wallMs ? b : a));
  const over = r.ticks.filter((t) => t.wallMs > t.budgetMs);
  const refreshedAll = r.ticksNeeded !== null && r.refreshed >= r.tenants;
  const value = refreshedAll ? r.ticksNeeded : r.ticksRun;
  const pass = refreshedAll && r.ticksNeeded <= KF2_TARGET_TICKS && over.length === 0;
  const done = refreshedAll
    ? `${r.refreshed} of ${r.tenants} active tenants refreshed in ${r.ticksNeeded} ticks (${r.simulatedMinutes} simulated minutes)`
    : `${r.refreshed} of ${r.tenants} active tenants refreshed after ${r.ticksRun} ticks: not all`;
  const overText = over.length
    ? `; over budget: ${over.map((t) => `tick ${t.tick} ${t.wallMs} ms`).join(', ')}`
    : '; no tick over its budget';
  const detail = `${done}; slowest tick ${slowest.tick} ${slowest.wallMs} ms of its ${slowest.budgetMs} ms budget (${slowest.parts.join('+')})${overText}; isolation check on tick ${r.isolation.tick}: probe ${r.isolation.probeMs} ms (part ${r.isolation.partMs} ms, ${r.isolation.databases} database(s)); pages per tick ${r.ticks.map((t) => t.pages).join('/')}, rows per tick ${r.ticks.map((t) => t.rows).join('/')}; configurations: every fleet tenant holds a real published configuration copied from one provisioned by commitVersion, ${r.withConfig} snapshots carry its version`;
  return { value, target: KF2_TARGET, pass, detail };
}

// ---- the command ----

let child = null;
let stopping = false;

function erpPerfExists() {
  return psql('select datname from pg_database').split('\n').includes('erp_perf');
}

function cleanup() {
  if (erpPerfExists()) psql(CLEANUP_SQL, { db: 'erp_perf' });
}

/** Runs a command in its own process group, so a signal here can stop all of it. */
function run(cmd, args, capture = false) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
    });
    child = p;
    let stdout = '';
    p.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });
    p.on('error', () => {});
    p.on('close', (status) => {
      if (child === p) child = null;
      resolve({ status, stdout });
    });
  });
}

function step(result, what) {
  if (result.status !== 0) throw new Error(`\`${what}\` failed (${result.status})`);
  return result.stdout;
}

async function stop(signal) {
  if (stopping) return;
  stopping = true;
  const running = child;
  if (running?.pid) {
    const exited = new Promise((resolve) => running.once('close', resolve));
    try {
      process.kill(-running.pid, 'SIGTERM');
    } catch {}
    const timer = setTimeout(() => {
      try {
        process.kill(-running.pid, 'SIGKILL');
      } catch {}
    }, 5000);
    await exited;
    clearTimeout(timer);
  }
  try {
    cleanup();
    console.error(`kpi:fleet: stopped by ${signal}; the fleet is removed, no reading recorded`);
  } catch (e) {
    console.error(`kpi:fleet: stopped by ${signal}; removing the fleet failed: ${e.message}`);
  }
  process.exit(signal === 'SIGINT' ? 130 : 143);
}

async function main() {
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  const results = [];
  let kf2 = null;
  let failure = null;
  try {
    // The cleanup names the tables of the newest migrations: an `erp_perf` an older run left is
    // brought up to date first (migrations are additive; the seed runs the same command).
    if (erpPerfExists()) step(await run('pnpm', ['db:migrate', '--target', 'perf']), 'db:migrate');
    cleanup();
    for (const level of LEVELS) {
      step(await run('pnpm', ['perf:fleet-seed', '--tenants', String(level)]), 'perf:fleet-seed');
      const explain = level === LEVELS[LEVELS.length - 1];
      const args = ['exec', 'tsx', 'tools/perf/fleet-run.ts', '--tenants', String(level)];
      const out = step(
        await run('pnpm', explain ? [...args, '--explain'] : args, true),
        'fleet-run',
      );
      const r = parseResult(out);
      if (!r) throw new Error('the harness printed no result');
      const why = refusal(r, { explain });
      if (why) throw new Error(why);
      console.log(`kpi:fleet: ${level} tenants: ${p95s(r)}`);
      results.push(r);
      if (level === KF2_LEVEL) {
        const activeFleet = Number(
          psql(
            `select count(*) from platform.tenants where subdomain like 'fleet-%' and status = 'active'`,
            { db: 'erp_perf' },
          ),
        );
        const tickOut = step(
          await run('pnpm', ['exec', 'tsx', 'tools/perf/fleet-tick-run.ts'], true),
          'fleet-tick-run',
        );
        const k = parseKf2Result(tickOut);
        if (!k) throw new Error('the KF2 harness printed no result');
        const kWhy = kf2Refusal(k, { activeFleet });
        if (kWhy) throw new Error(kWhy);
        console.log(
          `kpi:fleet: KF2 ${k.refreshed} of ${k.tenants} refreshed in ${k.ticksNeeded ?? `more than ${k.ticksRun}`} ticks`,
        );
        kf2 = k;
      }
    }
  } catch (e) {
    failure = e;
  } finally {
    if (!stopping) cleanup();
  }
  if (stopping) return;
  if (failure) {
    console.error(`kpi:fleet: ${failure.message}; no reading recorded`);
    process.exit(1);
  }

  if (!kf2) {
    console.error('kpi:fleet: KF2 was not measured; no reading recorded');
    process.exit(1);
  }

  const reading = fleetReading(results);
  const health = kf2Reading(kf2);
  const kf1Exit = record('KF1', reading).exitCode;
  const kf2Exit = record('KF2', health).exitCode;
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    repoRoot,
    `| ${date} | ${process.env.KF1_STEP || 'T11BS05'} | KF1 | max p95 ${reading.value} ms at 5,000 tenants | ${reading.pass ? 'target met' : 'target missed'}; ${reading.detail} |`,
  );
  logRow(
    repoRoot,
    `| ${date} | ${process.env.KF2_STEP || 'T11DS05b'} | KF2 | ${health.value} ticks of one minute at 5,000 tenants | ${health.pass ? 'target met' : 'target missed'}; ${health.detail} |`,
  );
  console.log(`KF1: ${reading.detail}; target ${reading.pass ? 'met' : 'missed'}`);
  console.log(`KF2: ${health.detail}; target ${health.pass ? 'met' : 'missed'}`);
  process.exit(Math.max(kf1Exit, kf2Exit));
}

if (isMain(import.meta.url)) await main();
