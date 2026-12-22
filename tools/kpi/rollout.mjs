// `pnpm kpi:rollout [--gate]`: KF3, a rollout over 1,000 tenants (docs/design/part-11.md section
// 9, autobuild/steps/T11E-contract.md section 8). On database `erp_perf` it removes whatever an
// interrupted run left, makes sure the KPI's own template `kf3_rollout` has a published pair of
// versions n and n+1 (tools/perf/rollout-run.ts --prepare), seeds 1,000 active fleet tenants pinned
// to n (`pnpm perf:fleet-seed --tenants 1000 --template kf3_rollout@n`: their configurations and
// health snapshots carry the pin, the first one has the feature `staff`), and runs the harness
// tools/perf/rollout-run.ts: a rollout of n+1 through `runRolloutTick` with `observeMinutes` 0, a
// real failure planted in wave 2 after planning, a pause, a resume and the end. Then it removes the
// rollout and the fleet again, in a `finally` and on SIGTERM and SIGINT, so `erp_perf` is left as
// it was (the template stays: a published template version is never deleted, and the next run
// reuses it). KF3 passes when 0 targets are lost, 0 are applied twice (read from the tenants'
// configuration versions), the planted failure paused the rollout after wave 2 before any target
// of wave 3 was applied, and the rollout finished after the resume; the durations are recorded.
// Writes autobuild/kpi.json and a row of docs/KPI_LOG.md and exits 0 once measured (with `--gate`,
// 1 when a condition fails); exits 1 and records nothing when the run cannot be trusted (fewer
// than 1,000 targets planned, a tick over its budget or with a failed unit, no pause, a planted
// failure that did not fail).
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { psql } from '../db/lib.mjs';
import { CLEANUP_SQL as FLEET_CLEANUP_SQL } from './fleet.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const KF3_TENANTS = 1000;
export const KF3_BUDGET_MS = 20_000;
export const KF3_STEP_MS = 30_000;
export const KF3_TEMPLATE_KEY = 'kf3_rollout';
/** The wave the failure is planted in, and the first wave that must wait for the resume. */
export const PLANTED_WAVE = 2;
export const KF3_TARGET =
  '1,000 tenants: 0 targets lost, 0 applied twice; the planted failure in wave 2 pauses before wave 3; finished after resume; duration recorded';

/** The rollouts of the KPI's template, for the statements of the cleanup. */
const KF3_ROLLOUTS = `(select r.id from platform.rollouts r
                        join platform.templates t on t.id = r.template_id
                       where t.key = '${KF3_TEMPLATE_KEY}')`;

/**
 * Removes every row of a run: the alert of its rollout, the targets and the rollout, the `kf3.*`
 * cursors, the feature override of the fleet and the jobs its configuration versions queued
 * (`jobs.due`: every upgrade and the planted publish queue a `config.published` that no worker
 * runs in `erp_perf`) and the ticks of the change feed they wrote (`feed.ticks`: one per save, which
 * nothing expires in `erp_perf`); then the fleet itself with the cleanup of `kpi:fleet`, whose
 * `purge_tenant` takes every row of schema `tenant`. Run as the database superuser.
 */
export const CLEANUP_SQL = `
  delete from platform.alerts where key in (select 'rollout_paused:' || id::text from ${KF3_ROLLOUTS});
  delete from platform.rollout_targets where rollout_id in ${KF3_ROLLOUTS};
  delete from platform.rollouts where id in ${KF3_ROLLOUTS};
  delete from platform.job_cursors where name like 'kf3.%';
  delete from platform.tenant_overrides
   where tenant_id in (select id from platform.tenants where subdomain like 'fleet-%');
  delete from jobs.due
   where tenant_id in (select id from platform.tenants where subdomain like 'fleet-%');
  delete from jobs.failures
   where tenant_id in (select id from platform.tenants where subdomain like 'fleet-%');
  delete from feed.ticks
   where tenant_id in (select id from platform.tenants where subdomain like 'fleet-%');
  ${FLEET_CLEANUP_SQL}`;

/** The harness's `<prefix> {json}` line, or null when there is none or it is not an object. */
function lineOf(out, prefix) {
  const line = out.split('\n').find((l) => l.startsWith(`${prefix} `));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(prefix.length + 1));
    return r && typeof r === 'object' && !Array.isArray(r) ? r : null;
  } catch {
    return null;
  }
}

/** The `KF3_TEMPLATE {json}` line of `rollout-run.ts --prepare`, or null. */
export function parseTemplate(out) {
  const r = lineOf(out, 'KF3_TEMPLATE');
  return r && Number.isInteger(r.from) && Number.isInteger(r.to) && r.to > r.from ? r : null;
}

/** The `KF3_RESULT {json}` line of the harness, or null. */
export function parseKf3Result(out) {
  const r = lineOf(out, 'KF3_RESULT');
  return r && Array.isArray(r.ticks) && Array.isArray(r.planned) && Array.isArray(r.final)
    ? r
    : null;
}

const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const fmt = (n) => n.toLocaleString('en-US');

/** Why the result cannot be recorded, or null when it can. */
export function kf3Refusal(r) {
  const at = 'KF3';
  if (r.tenants !== KF3_TENANTS) {
    return `${at}: the fleet holds ${r.tenants} active tenants, not ${fmt(KF3_TENANTS)}`;
  }
  if (r.upgradesBefore !== 0) {
    return `${at}: the tenants held ${r.upgradesBefore} upgrade versions before the run`;
  }
  if (!Array.isArray(r.staffTenants) || r.staffTenants.length !== 1) {
    return `${at}: ${r.staffTenants?.length ?? 0} fleet tenants have the feature staff, not 1`;
  }
  const planned = r.planned.filter((t) => t.s === 'planned');
  if (planned.length < KF3_TENANTS) {
    return `${at}: ${planned.length} targets planned, fewer than ${fmt(KF3_TENANTS)}`;
  }
  const wave0 = planned.filter((t) => t.w === 0).map((t) => t.t);
  if (wave0.length !== 1 || wave0[0] !== r.staffTenants[0]) {
    return `${at}: wave 0 is not exactly the tenant with the feature staff`;
  }
  if (r.ticks.length === 0) return `${at}: no tick ran`;
  for (const [i, t] of r.ticks.entries()) {
    if (!finite(t?.wallMs)) return `${at}: tick ${i + 1} has no wall time`;
    if (t.budgetMs !== KF3_BUDGET_MS) {
      return `${at}: tick ${i + 1} had a budget of ${t.budgetMs} ms, not ${KF3_BUDGET_MS}`;
    }
    if (t.wallMs > t.budgetMs) {
      return `${at}: tick ${i + 1} took ${t.wallMs} ms, over its budget of ${t.budgetMs} ms`;
    }
    if (i > 0 && Date.parse(t.now) - Date.parse(r.ticks[i - 1].now) !== KF3_STEP_MS) {
      return `${at}: tick ${i + 1} is not ${KF3_STEP_MS / 1000} s after tick ${i}`;
    }
    if (!Array.isArray(t.errors)) return `${at}: tick ${i + 1} reports no error list`;
    if (t.errors.length > 0)
      return `${at}: tick ${i + 1} had failed units (${t.errors.join(', ')})`;
  }
  if (r.runState !== 'paused' || !r.atPause) {
    return `${at}: no pause (the rollout stopped ${r.runState})`;
  }
  const plant = r.plant;
  if (!plant || typeof plant.tenantId !== 'string') return `${at}: no failure was planted`;
  if (plant.wave !== PLANTED_WAVE) return `${at}: the failure was planted in wave ${plant.wave}`;
  if (!(plant.versionAfter > plant.versionBefore)) {
    return `${at}: the planted tenant published no new configuration`;
  }
  const planted = r.final.find((t) => t.t === plant.tenantId);
  if (planted?.s !== 'failed' || planted.u !== 0) {
    return `${at}: the planted failure did not fail (it ended ${planted?.s ?? 'missing'} with ${planted?.u ?? 0} upgrade versions)`;
  }
  return null;
}

/** Targets by state, as `applied 999, failed 1`. */
const byState = (targets) => {
  const counts = {};
  for (const t of targets) counts[t.s] = (counts[t.s] ?? 0) + 1;
  return Object.entries(counts)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([s, n]) => `${s} ${n}`)
    .join(', ');
};

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

/**
 * The KF3 reading: `value` is the number of broken conditions (0 lost, 0 applied twice, paused by
 * the planted failure after wave 2, no wave-3 target applied before the resume, done after it).
 */
export function kf3Reading(r, { commandMs } = {}) {
  const plantId = r.plant.tenantId;
  const planned = r.planned.filter((t) => t.s === 'planned');
  const final = new Map(r.final.map((t) => [t.t, t]));
  // Lost: a planned target that did not end applied or failed, a failed one other than the planted
  // one, or an applied one whose tenant holds no upgrade version.
  const lost = planned.filter((p) => {
    const t = final.get(p.t);
    if (!t) return true;
    if (t.s === 'failed') return t.t !== plantId;
    return t.s !== 'applied' || t.u < 1;
  });
  // Twice: a tenant holding more than one upgrade version to the target.
  const twice = r.final.filter((t) => t.u > 1);
  const pause = r.atPause;
  const early = pause.targets.filter((t) => t.w !== null && t.w <= PLANTED_WAVE);
  const waveUnfinished = early.filter((t) => t.s !== 'applied' && t.s !== 'failed');
  const pausedRight =
    pause.state === 'paused' &&
    pause.pauseReason === 'wave_failures' &&
    pause.wave === PLANTED_WAVE &&
    waveUnfinished.length === 0;
  const later = pause.targets.filter((t) => t.w !== null && t.w > PLANTED_WAVE);
  const laterApplied = later.filter((t) => t.s !== 'planned' || t.u > 0);
  const done = r.finalState === 'done';
  const broken = [
    lost.length === 0,
    twice.length === 0,
    pausedRight,
    later.length > 0 && laterApplied.length === 0,
    done,
  ].filter((ok) => !ok).length;

  const waves = {};
  for (const t of planned) waves[t.w] = (waves[t.w] ?? 0) + 1;
  const waveText = Object.entries(waves)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([w, n]) => `${w}:${n}`)
    .join(', ');
  const phaseTicks = {};
  for (const t of r.ticks) phaseTicks[t.phase] = (phaseTicks[t.phase] ?? 0) + 1;
  const slowest = r.ticks.reduce((a, b) => (b.wallMs > a.wallMs ? b : a));
  const phases = Object.entries(r.phasesMs ?? {})
    .map(([p, ms]) => {
      const n = phaseTicks[p] ?? 0;
      return `${p} ${seconds(ms)} (${n} ${n === 1 ? 'tick' : 'ticks'})`;
    })
    .join(', ');
  const plantFinal = final.get(plantId);
  const detail = [
    `${fmt(planned.length)} targets planned in waves ${waveText}`,
    `paused ${pause.state === 'paused' ? `at wave ${pause.wave} (${pause.pauseReason})` : `no: ${pause.state}`}; waves 0-2 at the pause: ${byState(early)}; later waves at the pause: ${byState(later)}, ${laterApplied.length} applied or holding an upgrade`,
    `final ${r.finalState}: ${byState(r.final)}; planted tenant in wave ${r.plant.wave} ${plantFinal?.s} (${plantFinal?.code ?? 'no code'})`,
    `lost ${lost.length}, applied twice ${twice.length} (from the tenants' configuration versions)`,
    `${r.ticks.length} ticks of ${fmt(r.budgetMs)} ms every ${r.stepMs / 1000} s: ${phases}; rollout total ${seconds(r.totalMs)}; slowest tick ${slowest.tick} (${slowest.phase}) ${slowest.wallMs} ms`,
    ...(finite(commandMs) ? [`command wall ${seconds(commandMs)}`] : []),
  ].join('; ');
  return { value: broken, target: KF3_TARGET, pass: broken === 0, detail };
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
    console.error(`kpi:rollout: stopped by ${signal}; the run is removed, no reading recorded`);
  } catch (e) {
    console.error(`kpi:rollout: stopped by ${signal}; removing the run failed: ${e.message}`);
  }
  process.exit(signal === 'SIGINT' ? 130 : 143);
}

async function main() {
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  const began = performance.now();
  let result = null;
  let failure = null;
  try {
    // The template is prepared before the seed, so `erp_perf` must exist and be up to date first.
    step(await run('node', ['tools/db/ensure.mjs']), 'db:ensure');
    if (!erpPerfExists()) psql('create database erp_perf owner erp_migrator');
    step(await run('pnpm', ['db:migrate', '--target', 'perf']), 'db:migrate');
    cleanup();
    const prepared = parseTemplate(
      step(
        await run('pnpm', ['exec', 'tsx', 'tools/perf/rollout-run.ts', '--prepare'], true),
        'rollout-run --prepare',
      ),
    );
    if (!prepared) throw new Error('the harness named no template version pair');
    step(
      await run('pnpm', [
        'perf:fleet-seed',
        '--tenants',
        String(KF3_TENANTS),
        '--template',
        `${KF3_TEMPLATE_KEY}@${prepared.from}`,
      ]),
      'perf:fleet-seed',
    );
    const out = step(
      await run('pnpm', ['exec', 'tsx', 'tools/perf/rollout-run.ts'], true),
      'rollout-run',
    );
    const r = parseKf3Result(out);
    if (!r) throw new Error('the harness printed no result');
    const why = kf3Refusal(r);
    if (why) throw new Error(why);
    result = r;
  } catch (e) {
    failure = e;
  } finally {
    if (!stopping) cleanup();
  }
  if (stopping) return;
  if (failure) {
    console.error(`kpi:rollout: ${failure.message}; no reading recorded`);
    process.exit(1);
  }
  const reading = kf3Reading(result, { commandMs: performance.now() - began });
  const { exitCode } = record('KF3', reading);
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    repoRoot,
    `| ${date} | ${process.env.KF3_STEP || 'T11ES05b'} | KF3 | ${reading.value} conditions broken at ${fmt(KF3_TENANTS)} tenants | ${reading.pass ? 'target met' : 'target missed'}; ${reading.detail} |`,
  );
  console.log(`KF3: ${reading.detail}; target ${reading.pass ? 'met' : 'missed'}`);
  process.exit(exitCode);
}

if (isMain(import.meta.url)) await main();
