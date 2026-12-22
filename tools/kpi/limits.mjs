// `pnpm kpi:limits [--gate] [--only KL1,KL4]`: KL1 to KL5, whether the fair-use limits of track
// T06C do their job and cost nothing noticeable (docs/design/part-06.md section 9;
// autobuild/SPEC.md "KPIs of this track").
//
//  1. Database `erp_limits_kpi` is dropped, created, migrated and given the platform seed (plan
//     `standard`); its queues are made with `QueueOverrides` (`expireInSeconds` 5, `retryDelay`
//     1, tools/kpi/limits-child.ts mode `queues`), so a killed run of the `bulk` queue is taken
//     again within seconds instead of 100 to 160 (docs/DECISIONS.md, T06CS10).
//  2. Each KPI runs in child processes (`node --import tsx tools/kpi/limits-child.ts <mode>`) with
//     the test environment pointed at that database; the load runs in the child against the real
//     `createApp`, the import's rows are written by real worker processes. Order KL3, KL2, KL1,
//     KL5, KL4:
//     - KL3 cost: `me.get` 2,000 times with the memory rate store and 2,000 times with a
//       pass-through store, interleaved; the p95 difference plus the p95 of each part the
//       pass-through arm still runs (`chargeRate` and the headers, the database place, the quota
//       pre-check), each timed alone 2,000 times. Then the same for `portal.me` of a portal user
//       on the portal API (no quota pre-check: no portal procedure has a quota). The reading is
//       the larger of the two paths. Target: at most 1 ms.
//     - KL2 accuracy (`enforce`): 1,200 `me.get` of one user, one every 50 ms, against `rate.user`
//       600. Target: 594 to 606 answered 200, every other answer a 429 with `Retry-After`.
//     - KL1 neighbour (`enforce`): tenant B's `records.list` (50 rows) p95 over 300 calls alone,
//       then while tenant A keeps 64 requests in flight and its import of 5,000 rows runs (at
//       least 300 calls). Target: loaded p95 at most 1.5 times the p95 alone.
//     - KL5 observe: the loads of KL1 and KL2 with `limits.enforce` 0. Target: 0 refusals;
//       `over.rate.*` counted in `platform.usage_daily` for both loads, and `over.db.concurrent`
//       for tenant A when it held more than its 4 places at once.
//     - KL4 import: an import of 5,000 rows (the name of each is its row number) while the worker
//       is killed with SIGKILL five times, each time after it wrote rows of a slice the previous
//       kill did not cut and while rows were left. Target: 5,000 distinct row numbers, none twice,
//       `importStatus.created` 5,000, and `records.importStart` answered within 2 s.
//  3. The database is dropped.
//
// Each KPI is written into autobuild/kpi.json (with its target text) and a row of
// docs/KPI_LOG.md (step from KL_STEP, default T06CS10), and one line is printed. A measurement
// that broke records `value: null, pass: false`. Exit: 1 when a measurement broke; with `--gate`
// also 1 when a reading misses its target; else 0. Each measurement is stopped after 8 minutes
// and the whole command after 20; every child is stopped before it exits.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';

export const DATABASE = 'erp_limits_kpi';
export const KPIS = ['KL1', 'KL2', 'KL3', 'KL4', 'KL5'];
/** The order of the run: the quiet measurements first, the import with kills last. */
export const RUN_ORDER = ['KL3', 'KL2', 'KL1', 'KL5', 'KL4'];
export const MEASURE_MAX_MS = 8 * 60_000;
export const TOTAL_MAX_MS = 20 * 60_000;

export const KL1_RATIO_MAX = 1.5;
export const KL1_MIN_SAMPLES = 300;
export const KL2_REQUESTS = 1200;
export const KL2_ACCEPTED = [594, 606];
export const KL3_MAX_MS = 1;
export const KL3_MIN_CALLS = 2000;
export const KL4_ROWS = 5000;
export const KL4_KILLS = 5;
export const KL4_START_MAX_MS = 2000;

export const TARGETS = {
  KL1: "tenant B's records.list p95 while tenant A runs 64 requests at once and an import of 5,000 rows <= 1.5 x B alone (enforce)",
  KL2: '1,200 requests of one user evenly over one minute against rate.user 600: 594 to 606 accepted, every refusal with Retry-After',
  KL3: 'the limit code adds <= 1 ms at p95 to a member or a portal request',
  KL4: '5,000 rows with the worker killed 5 times: every row number exactly once, importStatus.created 5,000, importStart <= 2 s',
  KL5: 'the loads of KL1 and KL2 in observe: 0 refusals, over.rate.* (and over.db.concurrent when places were short) counted',
};

// ---------------------------------------------------------------------------------------------
// Pure parts (tools/kpi/test/limits.test.ts).

/** The nearest-rank percentile `p` (0..1) of a list of numbers; null for an empty list. */
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}
export const p95 = (values) => percentile(values, 0.95);

const ms = (n) => Math.round(n * 100) / 100;
const fine = (n) => Math.round(n * 1000) / 1000;
const count = (statuses, pick) =>
  Object.entries(statuses ?? {})
    .filter(([key]) => pick(key))
    .reduce((sum, [, n]) => sum + n, 0);
const isOk = (key) => key === '200';
const isRefusal = (key) =>
  key.startsWith('429') || /RATE_LIMITED|TENANT_BUSY|QUOTA_EXCEEDED/.test(key);

/** `--gate` and `--only KL1,KL4` (or `--only=KL1,KL4`); an unknown KPI id throws. */
export function parseArgs(argv = process.argv.slice(2)) {
  let only = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--only') only = argv[++i] ?? '';
    else if (arg.startsWith('--only=')) only = arg.slice('--only='.length);
  }
  let selected = KPIS;
  if (only !== null) {
    const ids = only
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const unknown = ids.filter((id) => !KPIS.includes(id));
    if (ids.length === 0 || unknown.length > 0) {
      throw new Error(`--only takes KPI ids of ${KPIS.join(', ')}; got "${only}"`);
    }
    selected = ids;
  }
  return { gate: argv.includes('--gate'), kpis: RUN_ORDER.filter((id) => selected.includes(id)) };
}

/** KL1. Throws when either phase has fewer than 300 samples. */
export function kl1Reading(r) {
  if (r.aloneMs.length < KL1_MIN_SAMPLES || r.loadedMs.length < KL1_MIN_SAMPLES) {
    throw new Error(
      `KL1 took ${r.aloneMs.length} and ${r.loadedMs.length} samples, fewer than ${KL1_MIN_SAMPLES}`,
    );
  }
  if (!(r.duringImport > 0)) throw new Error("KL1: no sample of B was taken while A's import ran");
  const alone = p95(r.aloneMs);
  const loaded = p95(r.loadedMs);
  const ratio = Math.round((loaded / alone) * 100) / 100;
  const bNotOk = count(r.bStatuses, (k) => !isOk(k));
  const pass = ratio <= KL1_RATIO_MAX && bNotOk === 0;
  const detail =
    `B list p95 ${ms(alone)} ms alone (${r.aloneMs.length} calls), ${ms(loaded)} ms beside A ` +
    `(${r.loadedMs.length} calls, ${r.duringImport} while A's import ran, ${r.loadedSeconds} s); ` +
    `ratio ${ratio}; B answers ${JSON.stringify(r.bStatuses)}; A: ${r.aRequests} requests ` +
    `${JSON.stringify(r.aStatuses)}, at most ${r.maxPlaces} database places at once; ` +
    `A's import ${r.importStatus}`;
  return { value: ratio, pass, detail };
}

/** KL2. Throws when fewer than 1,200 requests were answered. */
export function kl2Reading(r) {
  if (r.answers.length < KL2_REQUESTS) {
    throw new Error(`KL2 made ${r.answers.length} requests, fewer than ${KL2_REQUESTS}`);
  }
  const accepted = r.answers.filter((a) => a.status === 200).length;
  const refused = r.answers.filter((a) => a.status === 429);
  const withoutRetry = refused.filter((a) => !(Number(a.retryAfter) >= 1)).length;
  const other = r.answers.length - accepted - refused.length;
  const [min, max] = KL2_ACCEPTED;
  const pass = accepted >= min && accepted <= max && withoutRetry === 0 && other === 0;
  const detail =
    `${accepted} of ${r.answers.length} accepted over ${ms(r.spanMs / 1000)} s (largest gap ` +
    `${r.maxGapMs} ms), ${refused.length} refused with 429 (${withoutRetry} without Retry-After)` +
    `${other ? `, ${other} other answers` : ''}`;
  return { value: accepted, pass, detail };
}

/**
 * One path of KL3 (`what` is its procedure). The value is the p95 difference of the two arms (at
 * least 0: a negative difference is noise and lowers nothing) plus the p95 of each part the
 * pass-through arm still runs. `quota` is absent on the portal, whose procedures have none.
 */
function kl3Path(what, r, { quota }) {
  if (r.calls < KL3_MIN_CALLS || r.partCalls < KL3_MIN_CALLS) {
    throw new Error(
      `KL3 (${what}) made ${Math.min(r.calls, r.partCalls)} calls, fewer than ${KL3_MIN_CALLS}`,
    );
  }
  const notOk = Object.values(r.notOk ?? {}).reduce((s, n) => s + n, 0);
  if (notOk > 0) throw new Error(`KL3 (${what}): ${notOk} calls did not answer 200`);
  const diff = r.onP95 - r.offP95;
  const parts = r.parts.charge + r.parts.place + (quota ? r.parts.quota : 0);
  const value = fine(Math.max(0, diff) + parts);
  const detail =
    `${what} ${value} ms: p95 ${fine(r.onP95)} ms with the limiter, ${fine(r.offP95)} ms with ` +
    `a pass-through store (difference ${fine(diff)} ms; p50 ${fine(r.onP50)} / ${fine(r.offP50)}), ${r.calls} ` +
    `interleaved calls each; parts timed alone (p95 of ${r.partCalls} each): chargeRate and ` +
    `headers ${fine(r.parts.charge)} ms, database place ${fine(r.parts.place)} ms` +
    `${quota ? `, quota pre-check ${fine(r.parts.quota)} ms` : ''}`;
  return { value, detail };
}

/**
 * KL3. The reading is the larger of the member path (`me.get`) and the portal path (`portal.me`,
 * `r.portal`); a run without the portal path throws.
 */
export function kl3Reading(r) {
  const member = kl3Path('me.get', r, { quota: true });
  if (!r.portal) throw new Error('KL3 has no portal part');
  const portal = kl3Path('portal.me', r.portal, { quota: false });
  const value = Math.max(member.value, portal.value);
  return {
    value,
    pass: value <= KL3_MAX_MS,
    detail: `${member.detail}; ${portal.detail}`,
  };
}

/** KL4. Throws when fewer than five kills counted. */
export function kl4Reading(r) {
  const counted = r.kills.filter((k) => k.gone && k.rows > 0 && k.left > 0);
  if (counted.length < KL4_KILLS) {
    throw new Error(`KL4 made ${counted.length} counted kills, fewer than ${KL4_KILLS}`);
  }
  const twice = r.total - r.distinctNames;
  const created = r.status?.created ?? null;
  const pass =
    r.distinctRows === KL4_ROWS &&
    r.total === KL4_ROWS &&
    twice === 0 &&
    created === KL4_ROWS &&
    r.status?.status === 'done' &&
    r.startMs <= KL4_START_MAX_MS;
  const kills = counted.map((k) => `${k.pid} (${k.rows} rows, ${k.left} left)`).join(', ');
  const detail =
    `${r.distinctRows} distinct row numbers of ${KL4_ROWS} in ${r.total} records (${twice} twice); ` +
    `importStatus ${r.status?.status} created ${created}; importStart ${r.startMs} ms; ` +
    `${counted.length} kills with SIGKILL: ${kills}; done after ${r.tookS} s`;
  return { value: r.distinctRows, pass, detail };
}

/** KL5. The value is the number of refusals of both loads. */
export function kl5Reading(r) {
  const n = r.neighbour;
  const refusals =
    count(n.aStatuses, isRefusal) +
    count(n.bStatuses, isRefusal) +
    count(r.even.statuses, isRefusal);
  const other =
    count(n.aStatuses, (k) => !isOk(k) && !isRefusal(k)) +
    count(n.bStatuses, (k) => !isOk(k) && !isRefusal(k)) +
    count(r.even.statuses, (k) => !isOk(k) && !isRefusal(k));
  const rate = (o) =>
    Object.entries(o ?? {})
      .filter(([m]) => m.startsWith('over.rate.'))
      .reduce((s, [, v]) => s + v, 0);
  const aRate = rate(r.over.a);
  const evenRate = rate(r.over.even);
  const aDb = r.over.a?.['over.db.concurrent'] ?? 0;
  const placesShort = n.maxPlaces > 4;
  const pass =
    refusals === 0 && other === 0 && aRate > 0 && evenRate > 0 && (!placesShort || aDb > 0);
  const detail =
    `${refusals} refusals${other ? `, ${other} other errors` : ''}; KL1 load: A ` +
    `${n.aRequests} requests ${JSON.stringify(n.aStatuses)}, at most ${n.maxPlaces} places at ` +
    `once, A counted ${JSON.stringify(r.over.a)}, B ${JSON.stringify(r.over.b)}; KL2 load ` +
    `${JSON.stringify(r.even.statuses)} counted ${JSON.stringify(r.over.even)}`;
  return { value: refusals, pass, detail };
}

/** The reading of a measurement that broke. */
export function brokenReading(error) {
  const why = error instanceof Error ? error.message : String(error);
  return { value: null, pass: false, detail: `measurement broke: ${why}` };
}

/** 1 when a measurement broke, or with `--gate` when a reading is not a pass; else 0. */
export function exitCodeOf(entries, gate) {
  const verdicts = entries.map((e) => kpiVerdict(e));
  if (verdicts.includes('none')) return 1;
  return gate && verdicts.some((v) => v !== 'pass') ? 1 : 0;
}

/** The KPI_LOG row of a reading. */
export function logLine(date, step, id, entry, extra = '') {
  const reading =
    entry.value === null || entry.value === undefined ? 'no reading' : String(entry.value);
  const verdict =
    kpiVerdict(entry) === 'none'
      ? 'measurement broke'
      : entry.pass
        ? 'target met'
        : 'target missed';
  return `| ${date} | ${step} | ${id} | ${reading}: ${entry.detail} | ${verdict}; pnpm kpi:limits${extra} |`;
}

// ---------------------------------------------------------------------------------------------
// The run.

const CHILD_FILE = join(repoRoot, 'tools', 'kpi', 'limits-child.ts');
const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const log = (line) => console.log(`kpi:limits: ${line} (${since()})`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const children = new Set();

/** The test environment (.env.test) with every database URL pointed at `DATABASE`. */
export function limitsEnv(base = process.env, root = repoRoot) {
  const test = parseEnv(readFileSync(join(root, '.env.test'), 'utf8'));
  const kept = Object.entries(base).filter(([name]) => !name.includes('DATABASE_URL'));
  const out = { ...Object.fromEntries(kept), ...test };
  for (const [name, value] of Object.entries(test)) {
    if (!name.includes('DATABASE_URL')) continue;
    const url = new URL(value);
    url.pathname = `/${DATABASE}`;
    out[name] = url.toString();
  }
  out.FAKE_INBOX_DIR = join('.tmp', 'kpi-limits', 'inbox');
  out.FAKE_EGRESS_DIR = join('.tmp', 'kpi-limits', 'egress');
  // The product's transaction limits, not the test value.
  delete out.TENANT_TX_LIMIT_MS;
  delete out.LIMITS_ENFORCE;
  out.TSX_TSCONFIG_PATH = join(root, 'tools/dev/tsconfig.json');
  return out;
}

let env = null;

function spawnChild(mode, config = {}) {
  const proc = spawn(
    process.execPath,
    ['--import', 'tsx', CHILD_FILE, mode, JSON.stringify(config)],
    { cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  children.add(proc);
  const lines = [];
  const take = (stream, echo) => {
    let rest = '';
    stream.on('data', (chunk) => {
      const parts = (rest + chunk.toString('utf8')).split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts) {
        if (!line) continue;
        lines.push(line);
        if (echo(line)) console.log(`  [${mode} ${proc.pid}] ${line.slice(0, 400)}`);
      }
    });
  };
  take(proc.stdout, (line) => /^(ready|KL_QUEUES)/.test(line));
  take(proc.stderr, () => true);
  const exited = new Promise((resolve) => {
    proc.once('exit', (code, signal) => {
      children.delete(proc);
      resolve({ code, signal });
    });
  });
  return { proc, pid: proc.pid, lines, exited };
}

/** Runs a child to its end and answers the JSON of its `<marker> {json}` line. */
async function runChild(mode, config, marker, deadline) {
  const child = spawnChild(mode, config);
  const timer = setTimeout(() => child.proc.kill('SIGKILL'), Math.max(1, deadline - Date.now()));
  const { code, signal } = await child.exited;
  clearTimeout(timer);
  if (code !== 0) {
    throw new Error(
      `limits-child ${mode} failed (${code ?? signal}${signal === 'SIGKILL' ? ', out of time' : ''})`,
    );
  }
  if (!marker) return null;
  const line = child.lines.find((l) => l.startsWith(`${marker} `));
  if (!line) throw new Error(`limits-child ${mode} printed no ${marker}`);
  return JSON.parse(line.slice(marker.length + 1));
}

async function until(what, probe, ms, deadline) {
  const end = Math.min(Date.now() + ms, deadline);
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: not within ${Math.round(ms / 1000)} s`);
    await sleep(250);
  }
}

async function startWorker(deadline) {
  const child = spawnChild('worker');
  await until(
    `worker ${child.pid} ready`,
    async () => {
      if (child.proc.exitCode !== null) throw new Error(`worker ${child.pid} exited at start`);
      return child.lines.some((l) => l === `ready ${child.pid}`);
    },
    90_000,
    deadline,
  );
  return child;
}

/** SIGTERM, then SIGKILL after 30 seconds. */
async function stopChild(child) {
  if (child.proc.exitCode !== null || child.proc.signalCode !== null) return;
  child.proc.kill('SIGTERM');
  const timer = setTimeout(() => child.proc.kill('SIGKILL'), 30_000);
  await child.exited;
  clearTimeout(timer);
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: repoRoot, env, stdio: 'inherit' });
    children.add(child);
    child.once('exit', (code) => {
      children.delete(child);
      resolve(code ?? 1);
    });
  });
}

const sql = (text) => psql(text, { db: DATABASE });

async function buildDatabase() {
  if ((await runCommand(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')])) !== 0) {
    throw new Error('tools/db/ensure.mjs failed');
  }
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  if ((await runCommand('pnpm', ['exec', 'tsx', 'packages/db/src/migrate.ts'])) !== 0) {
    throw new Error(`migrating ${DATABASE} failed`);
  }
  if ((await runCommand('pnpm', ['exec', 'tsx', 'tools/seed/platform.mjs'])) !== 0) {
    throw new Error(`the platform seed of ${DATABASE} failed`);
  }
  const layout = sql(`select value from storage.defaults where key = 'records'`);
  if (layout !== 'split') throw new Error(`${DATABASE} has records layout "${layout}", not split`);
}

function dropDatabase() {
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`kpi:limits: ${DATABASE} not dropped: ${error?.message ?? error}`);
  }
}

/** KL1 and KL5 need a worker for the imports; it is stopped whatever happens. */
async function withWorker(deadline, fn) {
  const worker = await startWorker(deadline);
  try {
    return await fn();
  } finally {
    await stopChild(worker);
  }
}

async function measureKl4(deadline) {
  const s = await runChild('kl4-start', {}, 'KL4_STARTED', deadline);
  log(`KL4: importStart answered in ${s.startMs} ms (${s.rows} rows)`);
  const t0 = Date.now();
  const rowsWritten = () =>
    Number(
      sql(
        `select count(*) from ${s.table} where tenant_id = '${s.tenantId}'
            and type_id = '${s.typeId}' and deleted_at is null`,
      ),
    );
  const state = () => {
    const [status, nextRow] = sql(
      `select status || ' ' || next_row from tenant.imports
        where tenant_id = '${s.tenantId}' and id = '${s.importId}'`,
    ).split(' ');
    return { status, nextRow: Number(nextRow) };
  };
  const kills = [];
  let idle = 0;
  let lastCut = -1;
  let worker = await startWorker(deadline);
  while (kills.length < KL4_KILLS) {
    const pid = worker.pid;
    const before = rowsWritten();
    // A kill lands in a slice the last kill did not cut (the import moved past that slice's
    // start), after this worker wrote rows of it.
    await until(
      `worker ${pid} writes rows of a new slice`,
      async () => rowsWritten() > before && state().nextRow > lastCut,
      180_000,
      deadline,
    );
    await sleep(300 + Math.floor(Math.random() * 1200));
    const left = KL4_ROWS - rowsWritten();
    const at = state();
    const rows = rowsWritten() - before;
    worker.proc.kill('SIGKILL');
    await worker.exited;
    const kill = { pid, gone: !alive(pid), rows, left, nextRow: at.nextRow };
    if (kill.gone && rows > 0 && left > 0 && at.status === 'running') {
      kills.push(kill);
      lastCut = at.nextRow;
      log(
        `KL4: kill ${kills.length}: pid ${pid} killed with SIGKILL, gone; ${rows} rows by it, ${left} left`,
      );
    } else {
      idle++;
      if (left <= 0 || at.status !== 'running')
        throw new Error('KL4: the import ended before five kills');
      log(`KL4: the kill of pid ${pid} does not count (${JSON.stringify(kill)}); again`);
    }
    worker = await startWorker(deadline);
  }
  try {
    await until(
      'KL4: the import done',
      async () => !['queued', 'running'].includes(state().status),
      Math.max(1000, deadline - Date.now()),
      deadline,
    );
  } finally {
    await stopChild(worker);
  }
  const tookS = Math.round((Date.now() - t0) / 1000);
  const check = await runChild(
    'kl4-check',
    { tenantId: s.tenantId, host: s.host, cookie: s.cookie, importId: s.importId },
    'KL4_CHECK',
    deadline,
  );
  const reading = kl4Reading({ ...check, startMs: s.startMs, kills, tookS });
  if (idle) reading.detail += `; ${idle} kill(s) that did not count, done again`;
  return reading;
}

async function measure(id, deadline) {
  if (id === 'KL1') {
    const r = await withWorker(deadline, () =>
      runChild('kl1', { mode: 'enforce' }, 'KL1_RESULT', deadline),
    );
    return kl1Reading(r);
  }
  if (id === 'KL2')
    return kl2Reading(await runChild('kl2', { mode: 'enforce' }, 'KL2_RESULT', deadline));
  if (id === 'KL3') return kl3Reading(await runChild('kl3', {}, 'KL3_RESULT', deadline));
  if (id === 'KL5') {
    const r = await withWorker(deadline, () => runChild('kl5', {}, 'KL5_RESULT', deadline));
    return kl5Reading(r);
  }
  if (id === 'KL4') return measureKl4(deadline);
  throw new Error(`unknown KPI ${id}`);
}

async function stopAll() {
  await Promise.all(
    [...children].map(
      (proc) =>
        new Promise((resolve) => {
          if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
          proc.once('exit', resolve);
          proc.kill('SIGTERM');
          setTimeout(() => proc.kill('SIGKILL'), 30_000).unref();
        }),
    ),
  );
}

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`kpi:limits: ${error.message}`);
    process.exit(2);
  }
  const step = process.env.KL_STEP || 'T06CS10';
  env = limitsEnv();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const proc of children) proc.kill('SIGKILL');
      process.exit(1);
    });
  }
  const end = started + TOTAL_MAX_MS;
  const readings = {};
  let built = null;
  try {
    log(`building ${DATABASE}`);
    await buildDatabase();
    await runChild('queues', {}, 'KL_QUEUES', Date.now() + 120_000);
    built = true;
  } catch (error) {
    built = error;
  }
  for (const id of args.kpis) {
    if (built !== true) {
      readings[id] = brokenReading(built);
      continue;
    }
    const deadline = Math.min(Date.now() + MEASURE_MAX_MS, end);
    log(`${id}: measuring`);
    try {
      if (Date.now() >= end) throw new Error('the whole command ran out of its 20 minutes');
      readings[id] = await measure(id, deadline);
    } catch (error) {
      readings[id] = brokenReading(error);
    }
    await stopAll();
    log(`${id}: ${readings[id].value} (${readings[id].pass ? 'target met' : 'target not met'})`);
  }
  await stopAll();
  dropDatabase();
  const date = new Date().toISOString().slice(0, 10);
  const entries = [];
  for (const id of args.kpis) {
    const { entry } = record(id, { ...readings[id], target: TARGETS[id] }, []);
    entries.push(entry);
    logRow(repoRoot, logLine(date, step, id, entry, ` (whole run ${since()})`));
    const verdict = kpiVerdict(entry);
    console.log(
      `${id}: ${entry.value ?? 'no reading'}; ${entry.detail}; ${
        verdict === 'none'
          ? 'measurement broke'
          : verdict === 'pass'
            ? 'target met'
            : 'target missed'
      }`,
    );
  }
  process.exit(exitCodeOf(entries, args.gate));
}

if (isMain(import.meta.url)) await main();
