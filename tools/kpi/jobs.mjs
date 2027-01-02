// `pnpm kpi:jobs`: KJ1 to KJ3, the delivery promises of the background jobs (docs/design/part-02.md
// section 9; docs/ARCHITECTURE.md section 20), measured with real worker processes and the real
// queue.
//
//  1. Database `erp_jobs_kpi` (target `jobs` of @erp/db) is dropped, created and migrated; 20
//     tenants are made on a plan with feature `core`.
//  2. KJ1 delivery: 2,000 events over the 20 tenants, each taken by two probe jobs (4,000 runs).
//     The worker is killed with SIGKILL five times at random moments while jobs run, each time
//     after it wrote an effect, and started again. A kill counts when the killed process is gone,
//     had written at least one effect and work was left; otherwise it is done again. Pass: every
//     event has both jobs recorded and its `processed_at` (0 lost), no event and job has two
//     effects (0 twice). The kills leave runs queued twice: the effects are read, and KJ2 starts,
//     only when no job of KJ1 is left. A queue that is not empty after 120 s fails the KPI.
//  3. KJ2 delay: with one fresh worker and an empty queue, 500 events committed at a steady 10
//     per second; p95 of the time from the commit (`created_at` of the outbox row) to the
//     handler's start <= 3 s.
//  4. KJ3 fairness: on the same worker, one tenant queues 2,000 `automation` probe jobs; once they
//     run, another tenant commits 100 events one after another (one a second), each taken by an
//     `automation` probe job; p95 of their wait from the commit to the handler's start <= 5 s.
//
// Every worker is `node --import tsx tools/kpi/jobs-worker.ts worker` (a SIGKILL then reaches the
// worker itself, not a wrapper). Each probe run writes one audit row (action `kjprobe.effect`)
// with its event, job, start time and process id; the readings are read from those rows.
//
// Writes KJ1, KJ2 and KJ3 into autobuild/kpi.json and a row each into docs/KPI_LOG.md (step
// from KJ_STEP, default T02AS18), prints three lines and stops its workers. Exits 0 when it
// measured; with `--gate`, 1 when a reading misses its target. Exits 1 without a reading when
// the measurement itself broke. `KJ_PROBE=unsafe` (read by the worker) makes the probe write its
// effect outside `ctx.commit`: that run prints its readings, records none, and with `--gate`
// exits 1 when it sees the double effects.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { AUDIT_ALL, isMain, OUTBOX_ALL, repoRoot, writeReading } from './lib.mjs';

export const DATABASE = 'erp_jobs_kpi';
export const TENANTS = 20;
export const EVENTS = 2000;
export const PROBE_JOBS = ['kjprobe.a', 'kjprobe.b'];
export const KILLS = 5;
export const DELAY_EVENTS = 500;
export const DELAY_GAP_MS = 100;
export const DELAY_P95_MAX_MS = 3000;
export const FLOOD_JOBS = 2000;
export const FAIR_EVENTS = 100;
export const FAIR_GAP_MS = 1000;
export const FAIR_P95_MAX_MS = 5000;

export const TARGETS = {
  KJ1: '0 lost, 0 effects twice: 2000 events x 2 jobs, worker killed 5 times',
  KJ2: 'p95 commit to handler start <= 3 s over 500 events',
  KJ3: "p95 wait <= 5 s for another tenant's 100 events beside 2000 queued automation jobs",
};

const WORKER_FILE = join(repoRoot, 'tools', 'kpi', 'jobs-worker.ts');
const EFFECT = 'kjprobe.effect';
const DELIVERY_TOPIC = 'kjprobe.delivery';
const DELAY_TOPIC = 'kjprobe.delay';
const FAIR_TOPIC = 'kjprobe.fair';
const FLOOD_JOB = 'kjprobe.flood';
/** How long KJ1 waits for every run after the start of its first worker. */
const KJ1_WAIT_MS = 480_000;
/** How long the jobs KJ1 left behind may take to end once every run is recorded. */
export const KJ1_EMPTY_MS = 120_000;
/** How long KJ2 and KJ3 wait for their last handler after the last commit. */
const LATE_WAIT_MS = 60_000;

const PASSWORDS = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
  ops: 'erp_ops_local',
  migrator: 'erp_migrator_local',
};

/** The connection variables of the measurement's database (the `jobs` target of @erp/db). */
export function jobsDbEnv() {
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

/** The 95th percentile (nearest rank) of a list of numbers; null for an empty list. */
export function p95(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)];
}

const seconds = (ms) => Math.round(ms / 10) / 100;

/**
 * KJ1. `events`: one entry per committed event, `{ id, processed, effects: { <job>: count } }`;
 * `kills`: the counted kills, `{ pid, gone, effects }`. Throws when the measurement is too small
 * to judge: fewer than 2,000 events, or fewer than five kills of a process that had done work.
 */
export function kj1Reading({ events, kills, jobs = PROBE_JOBS, tenants = TENANTS, extra = '' }) {
  if (events.length < EVENTS) {
    throw new Error(`KJ1 saw ${events.length} events, fewer than ${EVENTS}`);
  }
  const counted = kills.filter((k) => k.gone === true && k.effects > 0);
  if (counted.length < KILLS) {
    throw new Error(
      `KJ1 made ${counted.length} kills of a working process that is gone, fewer than ${KILLS}`,
    );
  }
  let lost = 0;
  let twice = 0;
  for (const event of events) {
    const counts = jobs.map((job) => event.effects?.[job] ?? 0);
    if (!event.processed || counts.some((n) => n < 1)) lost++;
    for (const n of counts) if (n > 1) twice += n - 1;
  }
  const pass = lost === 0 && twice === 0;
  const pids = counted.map((k) => `${k.pid} (${k.effects} effects)`).join(', ');
  const detail =
    `${events.length} events over ${tenants} tenants, ${events.length * jobs.length} runs ` +
    `(${jobs.length} probe jobs each); ${counted.length} kills with SIGKILL while jobs ran, ` +
    `each of a worker that had written effects: ${pids}; ${lost} lost, ${twice} database ` +
    `effects twice${extra}`;
  return { value: { lost, twice }, pass, detail };
}

/** Commits of a reading that never reached a handler count as waiting the whole `waitedMs`. */
function waits(committed, delaysMs, waitedMs) {
  const missing = Math.max(0, committed - delaysMs.length);
  return { missing, samples: [...delaysMs, ...Array(missing).fill(waitedMs)] };
}

/**
 * KJ2. `delaysMs`: per event that reached its handler, the milliseconds from the commit to the
 * handler's start; events that never did count as `waitedMs`. Throws below 500 committed events.
 */
export function kj2Reading({ committed, delaysMs, waitedMs, extra = '' }) {
  if (committed < DELAY_EVENTS) {
    throw new Error(`KJ2 committed ${committed} events, fewer than ${DELAY_EVENTS}`);
  }
  const { missing, samples } = waits(committed, delaysMs, waitedMs);
  const p = p95(samples);
  const pass = p <= DELAY_P95_MAX_MS && missing === 0;
  const detail =
    `p95 ${seconds(p)} s, p50 ${seconds(median(samples))} s, max ${seconds(Math.max(...samples))} s ` +
    `from commit to handler start over ${committed} events (${DELAY_GAP_MS} ms apart, one worker` +
    `${missing ? `; ${missing} never started` : ''})${extra}`;
  return { value: seconds(p), pass, detail };
}

/** The median (nearest rank). */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.5) - 1)];
}

/**
 * KJ3. `flood`: the automation jobs the first tenant queued; `floodLeft`: those of them not yet
 * started when the second tenant's last job started (0 means there was nothing to be fair
 * against); `delaysMs` as for KJ2. Throws when the flood or the second tenant's events are short.
 */
export function kj3Reading({ flood, floodLeft, committed, delaysMs, waitedMs, extra = '' }) {
  if (flood < FLOOD_JOBS) throw new Error(`KJ3 queued ${flood} jobs, fewer than ${FLOOD_JOBS}`);
  if (committed < FAIR_EVENTS) {
    throw new Error(`KJ3 committed ${committed} events, fewer than ${FAIR_EVENTS}`);
  }
  if (!(floodLeft > 0)) {
    throw new Error('KJ3: the queued jobs were all started before the other tenant finished');
  }
  const { missing, samples } = waits(committed, delaysMs, waitedMs);
  const p = p95(samples);
  const pass = p <= FAIR_P95_MAX_MS && missing === 0;
  const detail =
    `p95 ${seconds(p)} s, p50 ${seconds(median(samples))} s, max ${seconds(Math.max(...samples))} s ` +
    `wait of ${committed} automation jobs of one tenant (committed ${FAIR_GAP_MS} ms apart) while ` +
    `another tenant had ${flood} automation jobs queued (${floodLeft} not yet started at the end` +
    `${missing ? `; ${missing} never started` : ''})${extra}`;
  return { value: seconds(p), pass, detail };
}

// ---------------------------------------------------------------------------------------------
// The run.

const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const log = (line) => console.log(`kpi:jobs: ${line} (${since()})`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const children = new Set();

function childEnv() {
  return {
    ...process.env,
    ...jobsDbEnv(),
    TSX_TSCONFIG_PATH: join(repoRoot, 'tools/dev/tsconfig.json'),
  };
}

/** One child `node --import tsx tools/kpi/jobs-worker.ts <mode> <json>` with its output lines. */
function spawnChild(mode, config = {}) {
  const proc = spawn(
    process.execPath,
    ['--import', 'tsx', WORKER_FILE, mode, JSON.stringify(config)],
    { cwd: repoRoot, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] },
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
        if (echo(line)) console.log(`  [${mode} ${proc.pid}] ${line}`);
      }
    });
  };
  take(proc.stdout, (line) => /^(worker\.|KJ_COMMITTED)/.test(line));
  take(proc.stderr, () => true);
  const exited = new Promise((resolve) => {
    proc.once('exit', (code, signal) => {
      children.delete(proc);
      resolve({ code, signal });
    });
  });
  return { proc, pid: proc.pid, lines, exited };
}

/** Runs a child to its end; rejects when it fails. */
async function runChild(mode, config) {
  const child = spawnChild(mode, config);
  const { code, signal } = await child.exited;
  if (code !== 0) throw new Error(`jobs-worker ${mode} failed (${code ?? signal})`);
  return child.lines;
}

async function until(what, probe, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s`);
    await sleep(250);
  }
}

/**
 * What KJ1 left behind, in one snapshot: `pointers`, its events not yet handed to the queue, and
 * `jobs`, everything in the queue that waits, waits for another try or runs. Nothing but KJ1 has
 * queued work by then, so every job counts, whatever its name.
 */
export const KJ1_LEFT_SQL = `select json_build_object(
  'pointers', (select count(*) from jobs.due where topic = '${DELIVERY_TOPIC}'),
  'jobs', (select count(*) from pgboss.job where state in ('created', 'retry', 'active')))`;

/**
 * Resolves once `left()` counts no pointer and no job, with the first count and the time it took;
 * throws when that is not so within `limitMs`.
 */
export async function waitForEmptyQueue(left, limitMs = KJ1_EMPTY_MS, everyMs = 250) {
  const t0 = Date.now();
  let first;
  for (;;) {
    const now = await left();
    first ??= now;
    const tookMs = Date.now() - t0;
    if (now.pointers === 0 && now.jobs === 0) return { first, tookMs };
    if (tookMs >= limitMs) {
      throw new Error(
        `KJ1: the queue is not empty ${limitMs / 1000} s after every run was recorded: ` +
          `${now.pointers} pointers and ${now.jobs} jobs left`,
      );
    }
    await sleep(everyMs);
  }
}

/** Starts a worker and resolves once it took its queues. */
async function startWorker() {
  const child = spawnChild('worker');
  await until(
    `worker ${child.pid} ready`,
    async () => {
      if (child.proc.exitCode !== null) throw new Error(`worker ${child.pid} exited at start`);
      return child.lines.some((l) => l === `ready ${child.pid}`);
    },
    60_000,
  );
  return child;
}

/** SIGTERM, then SIGKILL after 40 seconds. */
async function stopChild(child) {
  if (child.proc.exitCode !== null || child.proc.signalCode !== null) return;
  child.proc.kill('SIGTERM');
  const timer = setTimeout(() => child.proc.kill('SIGKILL'), 40_000);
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

const sql = (text) => psql(text, { db: DATABASE });
const count = (text) => Number(sql(text));
const json = (text) => JSON.parse(sql(text) || 'null');

const effectsOf = (pid) =>
  count(
    `select count(*) from ${AUDIT_ALL} src where action = '${EFFECT}' and detail->>'pid' = '${Number(pid)}'`,
  );
const openEvents = (topic) =>
  count(`select count(*) from ${OUTBOX_ALL} src where topic = '${topic}' and processed_at is null`);
const startedRuns = (topic) =>
  count(
    `select count(*) from ${AUDIT_ALL} a join ${OUTBOX_ALL} o
       on o.tenant_id = a.tenant_id and o.id = (a.detail->>'ref')::uuid
      where a.action = '${EFFECT}' and o.topic = '${topic}'`,
  );

/** Milliseconds from commit to the first handler start, per event of `topic` that started. */
function delaysOf(topic) {
  return (
    json(
      `select coalesce(json_agg(d), '[]') from (
         select extract(epoch from (min((a.detail->>'startedAt')::timestamptz) - o.created_at))
                * 1000 as d
           from ${OUTBOX_ALL} o
           join ${AUDIT_ALL} a
             on a.tenant_id = o.tenant_id and a.action = '${EFFECT}' and (a.detail->>'ref')::uuid = o.id
          where o.topic = '${topic}'
          group by o.tenant_id, o.id, o.created_at) x`,
    ) ?? []
  ).map(Number);
}

async function buildDatabase() {
  const ensure = await runCommand(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  if (ensure !== 0) throw new Error('tools/db/ensure.mjs failed');
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  const migrate = await runCommand('pnpm', ['db:migrate', '--target', 'jobs']);
  if (migrate !== 0) throw new Error('`pnpm db:migrate --target jobs` failed');
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: 'inherit' });
    children.add(child);
    child.once('exit', (code) => {
      children.delete(child);
      resolve(code ?? 1);
    });
  });
}

async function measureKj1(tenants) {
  await runChild('events', { tenantIds: tenants, topic: DELIVERY_TOPIC, total: EVENTS, gapMs: 0 });
  log(`KJ1: ${EVENTS} events committed over ${tenants.length} tenants`);
  const t0 = Date.now();
  let worker = await startWorker();
  const kills = [];
  let idle = 0;
  while (kills.length < KILLS) {
    const pid = worker.pid;
    await until(`worker ${pid} writes an effect`, async () => effectsOf(pid) > 0, 120_000);
    await sleep(500 + Math.floor(Math.random() * 2500));
    const left = openEvents(DELIVERY_TOPIC);
    worker.proc.kill('SIGKILL');
    await worker.exited;
    const kill = { pid, gone: !alive(pid), effects: effectsOf(pid), left };
    if (kill.gone && kill.effects > 0 && left > 0) {
      kills.push(kill);
      log(
        `KJ1: kill ${kills.length}: pid ${pid} killed with SIGKILL, gone, had written ` +
          `${kill.effects} effects; ${left} events open`,
      );
    } else {
      idle++;
      if (left === 0) throw new Error('KJ1: the work ended before five kills');
      log(`KJ1: the kill of pid ${pid} does not count (${JSON.stringify(kill)}); again`);
    }
    worker = await startWorker();
  }
  const expected = EVENTS * PROBE_JOBS.length;
  const finished = () =>
    openEvents(DELIVERY_TOPIC) === 0 &&
    count(
      `select count(*) from (select distinct a.tenant_id, a.detail->>'ref', a.detail->>'job'
         from ${AUDIT_ALL} a join ${OUTBOX_ALL} o
           on o.tenant_id = a.tenant_id and o.id = (a.detail->>'ref')::uuid
        where a.action = '${EFFECT}' and o.topic = '${DELIVERY_TOPIC}') x`,
    ) >= expected;
  const end = t0 + KJ1_WAIT_MS;
  while (!finished() && Date.now() < end) await sleep(2000);
  const allIn = finished();
  const tookS = Math.round((Date.now() - t0) / 1000);
  log(`KJ1: ${allIn ? 'every run recorded' : 'NOT every run recorded'} after ${tookS} s`);
  // Without every run KJ1 has lost work and says so below; there is no end to wait for.
  let emptied = '';
  if (allIn) {
    const { first, tookMs } = await waitForEmptyQueue(() => json(KJ1_LEFT_SQL));
    const left = first.pointers + first.jobs;
    emptied = `; queue empty ${seconds(tookMs)} s later (${left} left-over jobs)`;
    log(`KJ1: queue empty after ${seconds(tookMs)} s more; ${left} jobs were left over`);
  }
  await stopChild(worker);
  const events = json(
    `select coalesce(json_agg(json_build_object(
              'id', o.id, 'processed', o.processed_at is not null,
              'effects', (select coalesce(json_object_agg(e.job, e.n), '{}')
                            from (select a.detail->>'job' as job, count(*) as n
                                    from ${AUDIT_ALL} a
                                   where a.tenant_id = o.tenant_id and a.action = '${EFFECT}'
                                     and (a.detail->>'ref')::uuid = o.id
                                   group by 1) e))), '[]')
       from ${OUTBOX_ALL} o where o.topic = '${DELIVERY_TOPIC}'`,
  );
  return kj1Reading({
    events,
    kills,
    tenants: tenants.length,
    extra: `; all in after ${tookS} s${emptied}${idle ? `; ${idle} kill(s) of an idle worker done again` : ''}`,
  });
}

async function measureKj2(tenants) {
  const t0 = Date.now();
  await runChild('events', {
    tenantIds: tenants,
    topic: DELAY_TOPIC,
    total: DELAY_EVENTS,
    gapMs: DELAY_GAP_MS,
  });
  const committedAt = Date.now();
  await until(
    'KJ2 handlers',
    async () => startedRuns(DELAY_TOPIC) >= DELAY_EVENTS || Date.now() - committedAt > LATE_WAIT_MS,
    LATE_WAIT_MS + 5000,
  );
  const reading = kj2Reading({
    committed: count(`select count(*) from ${OUTBOX_ALL} src where topic = '${DELAY_TOPIC}'`),
    delaysMs: delaysOf(DELAY_TOPIC),
    waitedMs: Date.now() - t0,
  });
  log(`KJ2: ${reading.detail}`);
  return reading;
}

async function measureKj3(tenants) {
  const [floodTenant, fairTenant] = tenants;
  await runChild('queue', { tenantId: floodTenant, job: FLOOD_JOB, total: FLOOD_JOBS, batch: 100 });
  const flood = count(`select count(*) from ${OUTBOX_ALL} src where topic = 'job.${FLOOD_JOB}'`);
  await until('KJ3 the queued jobs run', async () => startedRuns(`job.${FLOOD_JOB}`) > 0, 60_000);
  log(`KJ3: ${flood} automation jobs queued by one tenant and running`);
  const t0 = Date.now();
  await runChild('events', {
    tenantIds: [fairTenant],
    topic: FAIR_TOPIC,
    total: FAIR_EVENTS,
    gapMs: FAIR_GAP_MS,
  });
  const committedAt = Date.now();
  await until(
    'KJ3 handlers',
    async () => startedRuns(FAIR_TOPIC) >= FAIR_EVENTS || Date.now() - committedAt > LATE_WAIT_MS,
    LATE_WAIT_MS + 5000,
  );
  const startedBefore = count(
    `select count(*) from ${AUDIT_ALL} a join ${OUTBOX_ALL} o
       on o.tenant_id = a.tenant_id and o.id = (a.detail->>'ref')::uuid
      where a.action = '${EFFECT}' and o.topic = 'job.${FLOOD_JOB}'
        and (a.detail->>'startedAt')::timestamptz <= (
          select max((b.detail->>'startedAt')::timestamptz) from ${AUDIT_ALL} b
            join ${OUTBOX_ALL} p on p.tenant_id = b.tenant_id and p.id = (b.detail->>'ref')::uuid
           where b.action = '${EFFECT}' and p.topic = '${FAIR_TOPIC}')`,
  );
  const reading = kj3Reading({
    flood,
    floodLeft: flood - startedBefore,
    committed: count(`select count(*) from ${OUTBOX_ALL} src where topic = '${FAIR_TOPIC}'`),
    delaysMs: delaysOf(FAIR_TOPIC),
    waitedMs: Date.now() - t0,
  });
  log(`KJ3: ${reading.detail}`);
  return reading;
}

async function stopAll() {
  await Promise.all(
    [...children].map(
      (proc) =>
        new Promise((resolve) => {
          if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
          proc.once('exit', resolve);
          proc.kill('SIGTERM');
          setTimeout(() => proc.kill('SIGKILL'), 40_000).unref();
        }),
    ),
  );
}

async function main() {
  const gate = process.argv.includes('--gate');
  const probeMode = process.env.KJ_PROBE || 'safe';
  const record = probeMode === 'safe';
  const step = process.env.KJ_STEP || 'T02AS18';
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const proc of children) proc.kill('SIGKILL');
      process.exit(1);
    });
  }
  let readings;
  try {
    log(`building ${DATABASE}${record ? '' : ` (KJ_PROBE=${probeMode}: no reading is recorded)`}`);
    await buildDatabase();
    const seeded = await runChild('seed', { tenants: TENANTS });
    const line = seeded.find((l) => l.startsWith('KJ_TENANTS '));
    const tenants = line ? JSON.parse(line.slice('KJ_TENANTS '.length)) : [];
    if (tenants.length !== TENANTS) throw new Error(`seeded ${tenants.length} tenants`);
    log(`${TENANTS} tenants`);
    const KJ1 = await measureKj1(tenants);
    const worker = await startWorker();
    let KJ2;
    let KJ3;
    try {
      KJ2 = await measureKj2(tenants);
      KJ3 = await measureKj3(tenants);
    } finally {
      await stopChild(worker);
    }
    readings = { KJ1, KJ2, KJ3 };
  } catch (error) {
    console.error(
      `kpi:jobs: ${error instanceof Error ? error.message : error}; no reading recorded`,
    );
    await stopAll();
    process.exit(1);
  }
  await stopAll();
  const total = since();
  const date = new Date().toISOString().slice(0, 10);
  for (const [id, r] of Object.entries(readings)) {
    const shown = typeof r.value === 'object' ? JSON.stringify(r.value) : r.value;
    console.log(`${id}: ${shown}; ${r.detail}; target ${r.pass ? 'met' : 'missed'}`);
    if (!record) continue;
    writeReading(id, { ...r, target: TARGETS[id] });
    const reading =
      id === 'KJ1'
        ? `${r.value.lost} lost, ${r.value.twice} twice of ${EVENTS} events, ${KILLS} kills`
        : `p95 ${r.value} s`;
    logRow(
      repoRoot,
      `| ${date} | ${step} | ${id} | ${reading} | ${r.pass ? 'target met' : 'target missed'}; pnpm kpi:jobs (whole run ${total}) |`,
    );
  }
  if (!record) console.log(`kpi:jobs: KJ_PROBE=${probeMode}: no reading recorded`);
  log('done');
  const missed = Object.values(readings).some((r) => !r.pass);
  process.exit(gate && missed ? 1 : 0);
}

if (isMain(import.meta.url)) await main();
