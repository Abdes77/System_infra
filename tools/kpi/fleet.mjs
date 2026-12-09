// `pnpm kpi:fleet [--gate]`: the fleet KPIs of part 11 (docs/design/part-11.md section 9).
// KF1, the staff tenant list: the p95 of the first page, a search and a filtered next page of
// `tenants.list`, at 5,000 tenants (target: each at most 200 ms) and at 50,000 (recorded, no
// target). It removes whatever an interrupted run left, seeds the fleet to each level
// (`pnpm perf:fleet-seed`), times it (tools/perf/fleet-run.ts) and removes the fleet again, in a
// `finally` and on SIGTERM and SIGINT, so `erp_perf` is left as K3 found it. Writes
// autobuild/kpi.json and a row of docs/KPI_LOG.md and exits 0 once measured (with `--gate`, 1
// when the target is missed); exits 1 and records nothing when the measurement cannot be
// trusted (a short page, a wrong total, too few runs, a plan that sorts every tenant). Built
// so that a second fleet reading (KF2, T11D) can be added to the same run.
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
const QUERY_NAMES = { first: 'first page', search: 'search', next: 'filtered next page' };

/** Removes every fleet row: the seed's connection, usage, hostnames, tenants and plans. */
export const CLEANUP_SQL = `
  select pg_terminate_backend(pid) from pg_stat_activity
   where datname = 'erp_perf' and application_name = 'erp-fleet-seed' and pid <> pg_backend_pid();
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
  const { first, search, next } = r.queries ?? {};
  if (!first || !search || !next) return `${at}: a query is missing`;
  if (first.total !== r.tenants) {
    return `${at}: the first page says ${first.total} tenants, platform.tenants holds ${r.tenants}`;
  }
  if (first.rows !== Math.min(size, r.tenants)) return `${at}: the first page is short`;
  if (!(search.total > 0)) return `${at}: the search matched nothing`;
  if (search.rows !== Math.min(size, search.total)) return `${at}: the search page is short`;
  if (next.page1Rows !== size || next.rows !== size) {
    return `${at}: the filtered pages are not full (${next.page1Rows}, ${next.rows} of ${size})`;
  }
  for (const [name, q] of Object.entries({ first, search, next })) {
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
  let failure = null;
  try {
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

  const reading = fleetReading(results);
  const { exitCode } = record('KF1', reading);
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    repoRoot,
    `| ${date} | ${process.env.KF1_STEP || 'T11BS05'} | KF1 | max p95 ${reading.value} ms at 5,000 tenants | ${reading.pass ? 'target met' : 'target missed'}; ${reading.detail} |`,
  );
  console.log(`KF1: ${reading.detail}; target ${reading.pass ? 'met' : 'missed'}`);
  process.exit(exitCode);
}

if (isMain(import.meta.url)) await main();
