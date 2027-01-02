// pnpm rehearse:standby [--log] [--gate]: the whole life of a standby on the build machine
// (docs/design/part-31.md 2.12), timed, with the readings KSB1 to KSB3 of section 9. Every command of
// the standby engine runs here together, in this process, on two private clusters:
//
//  1. `startPair` (clusters A and B of tools/standby/pg-local.mjs, both migrated); `standby:migrate`
//     (`standbyMigrate`: B first, then A, then the sync); `pnpm seed --urls-from-env` on A (the demo
//     tenants: acme with its members and records); `standby:init` (`standbyInit`), B streams A.
//  2. The client API in process against A (`testApp` of packages/server/src/testing.ts); a known
//     record read as admin@acme.test; a write load of 30 seconds through the API (`createLoad` of
//     tools/rehearse/load.mjs), each record creation remembered with the time its 2xx answer arrived;
//     the watcher (`standbyWatch`) every 2 seconds, its lag samples are KSB1.
//  3. `A.kill()` while the load still runs (the load then stops); `runSwitch --disaster --confirm main --driver local` over the targets `client` and
//     `admin` of tools/standby/targets.json: the driver `local` re-points this process's CLIENT_* and
//     ADMIN_* URLs at B (`@erp/db` keeps one pool per URL), stage `after` runs its default commands
//     (`pnpm jobs:rebuild`, `pnpm jobs:rebuild --staff`, `pnpm feed:reset -- --all`) against B, stage `health` asks `/api/health` of the in-process client and staff APIs. KSB2: the
//     scripted stages' time from the state file; sign-in and the known record on B; acknowledged
//     creations missing on B, older or newer than the switch's `dataUpTo` (none older may be lost).
//  4. `A.restart()`; `standby:cleanup --old-primary main`; `standby:init --rebuild` with A the standby
//     of B; the watcher again; a write load on B that goes on during `runSwitch --planned` back to A
//     (same targets and driver). KSB3: acknowledged creations missing on A (none may be) and the
//     pause, from the start of stage `fence` to the end of stage `hosting` (design 2.9).
//  5. One line per check and the three readings; `--log` appends the rows KSB1, KSB2 and KSB3 to
//     docs/KPI_LOG.md, the readings go to autobuild/kpi.json, `--gate` exits 1 on any miss. The
//     clusters are stopped and their folders removed at the end, also after a failure.
// A check that fails (a step of the run, not a reading) ends the run with exit 1; the readings not
// reached then are written as not measured.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { checkOptions } from '../backup/args.mjs';
import { LOCAL_ADMIN_AUTH_SECRET, root } from '../dev/lib.mjs';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { gateExit, writeReading } from '../kpi/lib.mjs';
import { DEFAULT_AFTER_SWITCH } from '../standby/after-switch.mjs';
import { runCleanup } from '../standby/cleanup.mjs';
import { loadStandbyConfig } from '../standby/config.mjs';
import { readTargets } from '../standby/hosting.mjs';
import { standbyMigrate } from '../standby/migrate.mjs';
import { envOf, startPair, stopAll, waitFor } from '../standby/pg-local.mjs';
import { errorText, shownArg, standbyCleaner } from '../standby/secrets.mjs';
import { standbyInit } from '../standby/setup.mjs';
import { standbyStatus } from '../standby/status.mjs';
import {
  DISASTER_TARGET_SECONDS,
  PLANNED_PAUSE_TARGET_SECONDS,
  reportOf,
  runSwitch,
} from '../standby/switch.mjs';
import { standbyWatch } from '../standby/watch.mjs';
import { createLoad, isOk, percentiles, prepare } from './load.mjs';

export const USAGE = 'pnpm rehearse:standby [--log] [--gate]';
export const KSB_IDS = ['KSB1', 'KSB2', 'KSB3'];
/** The targets of design section 9, as autobuild/kpi.json records them. */
export const KSB_TARGETS = {
  KSB1: 'lag under write load: p95 <= 5 s, never above 60 s',
  KSB2: 'disaster switch: scripted stages <= 300 s; sign-in and a known record after; 0 acknowledged writes older than dataUpTo lost',
  KSB3: 'planned switch back: 0 acknowledged writes lost; pause <= 120 s',
};
export const LIMITS = Object.freeze({
  lagP95Seconds: 5,
  lagMaxSeconds: 60,
  /** Fewer lag samples than this is no reading: 30 s of load at one check every 2 s gives ~15. */
  minLagSamples: 5,
  disasterSeconds: DISASTER_TARGET_SECONDS,
  pauseSeconds: PLANNED_PAUSE_TARGET_SECONDS,
  /** The whole run, start to clean-up (the brief: well under 10 minutes). */
  runSeconds: 600,
});

const HOST = 'acme.localhost:3000';
const EMAIL = 'admin@acme.test';
const APP_DOMAIN = 'localhost:3000';
const WORK = join(root, '.tmp', 'rehearse-standby');
const WATCH_INTERVAL_SECONDS = 2;
const LOAD_RATE = 40;
const LOAD_MS = 30_000;
/** The load on B runs this long before the planned switch starts, and this long after it ended. */
const LEAD_MS = 10_000;
const TAIL_MS = 5_000;
const INIT_MS = 180_000;
const WAIT_MS = 60_000;
const TARGET_NAMES = ['client', 'admin'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const seconds = (ms) => Math.round(ms / 100) / 10;

// ---------- the options ----------

/** `{ log, gate }` of the command line, or undefined after printing the usage. */
export function parseRehearseArgs(argv, log = console.error) {
  if (!checkOptions(argv.map(shownArg), ['--log', '--gate'], USAGE, log)) return undefined;
  return { log: argv.includes('--log'), gate: argv.includes('--gate') };
}

// ---------- the environments ----------

/** `base` without any database URL, so no address of the shell reaches a command of the run. */
export function withoutDbUrls(base = process.env) {
  return Object.fromEntries(
    Object.entries(base).filter(([name]) => !name.includes('DATABASE_URL')),
  );
}

/** The standby and hosting settings of a real deployment, which the rehearsal never inherits. */
const DEPLOYMENT_PREFIXES = ['STANDBY_', 'SWITCH_', 'VERCEL_'];

/**
 * The environment every command of the run starts from: `base` without any database URL
 * (`withoutDbUrls`) and without the shell's STANDBY_*, SWITCH_* and VERCEL_* settings, so a shell
 * that holds a deployment's standby configuration neither reaches its databases nor calls its
 * uptime heartbeat (STANDBY_HEARTBEAT_URL) from the watcher, and no limit of the shell
 * (STANDBY_LAG_LIMIT_SECONDS, STANDBY_SEQUENCE_MARGIN) changes what the rehearsal measures.
 */
export function rehearsalBase(base = process.env) {
  return Object.fromEntries(
    Object.entries(withoutDbUrls(base)).filter(
      ([name]) => !DEPLOYMENT_PREFIXES.some((prefix) => name.startsWith(prefix)),
    ),
  );
}

/** The URLs the API and the seed use on `cluster`: those of `envOf` and erp_dispatch's. */
export function apiEnvOf(cluster) {
  return { ...envOf(cluster), DISPATCH_TENANT_DATABASE_URL: cluster.url('erp', 'dispatch') };
}

/**
 * The SWITCH_ values (design 2.8) that point the targets `client` and `admin` at `cluster`, those of
 * `erp_ops` for `admin` included.
 */
export function switchVars(cluster) {
  const out = {};
  for (const target of TARGET_NAMES) {
    const url = cluster.url('erp', target);
    for (const name of ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL']) {
      out[`SWITCH_${target.toUpperCase()}_${name}`] = url;
    }
  }
  for (const name of ['OPS_PLATFORM_DATABASE_URL', 'OPS_TENANT_DATABASE_URL']) {
    out[`SWITCH_ADMIN_${name}`] = cluster.url('erp', 'ops');
  }
  return out;
}

/** The standby variables of a pair whose primary is `primary` and whose standby is `standby`. */
export function standbyVarsOf(primary, standby) {
  return {
    STANDBY_URLS: `main=${standby.url('erp', 'migrator')}`,
    STANDBY_REPLICATOR_URLS: `main=${standby.url('erp', 'replicator')}`,
    STANDBY_SOURCE_URLS: `main=${primary.url('erp', 'replicator')}`,
  };
}

/**
 * The function of the driver `local`: the target's new values become this process's
 * `<TARGET>_<VARIABLE>` (CLIENT_PLATFORM_DATABASE_URL …), the form `loadDbEnv` prefers; an address
 * of `erp_ops` keeps its own name (OPS_TENANT_DATABASE_URL …), the only one it is read by.
 */
export function repointer(env = process.env) {
  return async (target, variables) => {
    const prefix = target.name.toUpperCase().replaceAll('-', '_');
    for (const [name, value] of Object.entries(variables)) {
      env[name.startsWith('OPS_') ? name : `${prefix}_${name}`] = value;
    }
  };
}

// ---------- the load ----------

/**
 * A session for `createLoad` over an in-process client (`testApp().as(...)`): `call` answers as
 * `apiSession` of tools/rehearse/lib.mjs does, and every `records.create` answered 2xx with an id
 * is pushed to `acked` as `{ id, at }`, `at` the time (ms) the answer arrived. Nothing else counts
 * as acknowledged: an error, a time-out or another status is not.
 */
export function loadSession(client, { host, email, acked, now = Date.now }) {
  return {
    email,
    host,
    async call(procedure, input = {}) {
      const r = await client.call(procedure, input);
      if (procedure === 'records.create' && isOk(r.status) && typeof r.data?.id === 'string') {
        acked.push({ id: r.data.id, at: now() });
      }
      return {
        status: r.status,
        data: r.data,
        text: isOk(r.status) ? '' : JSON.stringify(r.data ?? null),
      };
    },
  };
}

// ---------- the readings ----------

/** The lag samples of the watcher's JSON lines: `{ name, state, lagSeconds }` per pair and check. */
export function lagSamples(lines) {
  const out = [];
  for (const line of lines) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event?.event !== 'standby.status' || !Array.isArray(event.pairs)) continue;
    for (const p of event.pairs) {
      out.push({ name: p.name, state: p.state, lagSeconds: p.lagSeconds ?? null });
    }
  }
  return out;
}

/** KSB1 of the samples: p95 and maximum of the lag; every sample must be streaming with a lag. */
export function ksb1Verdict(samples, limits = LIMITS) {
  const lags = samples
    .filter((s) => s.state === 'streaming' && typeof s.lagSeconds === 'number')
    .map((s) => s.lagSeconds);
  const p = percentiles(lags.map((s) => s * 1000));
  const p95 = p.p95 === null ? null : p.p95 / 1000;
  const max = p.max === null ? null : p.max / 1000;
  const reasons = [];
  if (samples.length < limits.minLagSamples) {
    reasons.push(`${samples.length} lag sample(s), fewer than ${limits.minLagSamples}`);
  }
  const off = samples.length - lags.length;
  if (off > 0) reasons.push(`${off} sample(s) not streaming or without a lag`);
  if (!(p95 !== null && p95 <= limits.lagP95Seconds)) {
    reasons.push(`lag p95 ${p95 ?? 'none'} s, over ${limits.lagP95Seconds} s`);
  }
  if (!(max !== null && max <= limits.lagMaxSeconds)) {
    reasons.push(`lag max ${max ?? 'none'} s, over ${limits.lagMaxSeconds} s`);
  }
  return {
    value: p95,
    pass: reasons.length === 0,
    reasons,
    text: `lag p95 ${p95 ?? 'none'} s, max ${max ?? 'none'} s over ${samples.length} sample(s) every ${WATCH_INTERVAL_SECONDS} s under write load`,
  };
}

/**
 * The acknowledged creations (`{ id, at }`) missing from `present` (a Set of ids), split at
 * `dataUpTo` (ISO time): `older` were acknowledged before it, `newer` at or after it. Without a
 * readable `dataUpTo` every missing one counts as older (nothing is excused).
 */
export function splitLost(acked, present, dataUpTo) {
  const upTo = typeof dataUpTo === 'string' ? Date.parse(dataUpTo) : Number.NaN;
  const older = [];
  const newer = [];
  for (const a of acked) {
    if (present.has(a.id)) continue;
    if (Number.isFinite(upTo) && a.at >= upTo) newer.push(a.id);
    else older.push(a.id);
  }
  return { older, newer };
}

/**
 * How many of the acknowledged creations (`{ id, at }`) were answered before `from` and how many at
 * or after `to` (ISO times, `to` default `from`). A time that cannot be read counts none: a reading
 * that needs writes on that side is then a miss, never a pass over nothing.
 */
export function ackedAround(acked, from, to = from) {
  const start = typeof from === 'string' ? Date.parse(from) : Number.NaN;
  const end = typeof to === 'string' ? Date.parse(to) : Number.NaN;
  return {
    before: acked.filter((a) => a.at < start).length,
    after: acked.filter((a) => a.at >= end).length,
  };
}

/** KSB2 of a disaster switch; `ackedOlder`: the acknowledged writes older than `dataUpTo`. */
export function ksb2Verdict(r, limits = LIMITS) {
  const reasons = [];
  if (r.switchCode !== 0) reasons.push(`the disaster switch exited with ${r.switchCode}`);
  if (!(typeof r.stagesSeconds === 'number' && r.stagesSeconds <= limits.disasterSeconds)) {
    reasons.push(
      `scripted stages ${r.stagesSeconds ?? 'unknown'} s, over ${limits.disasterSeconds} s`,
    );
  }
  if (!r.signedIn) reasons.push('the sign-in on the standby failed');
  if (!r.knownRecord) reasons.push('the known record was not read back on the standby');
  if (!(r.ackedOlder > 0)) reasons.push('no acknowledged write older than dataUpTo to check');
  if (r.lostOlder !== 0) {
    reasons.push(`${r.lostOlder} acknowledged write(s) older than dataUpTo lost`);
  }
  return {
    value: r.stagesSeconds ?? null,
    pass: reasons.length === 0,
    reasons,
    text:
      `disaster switch: scripted stages ${r.stagesSeconds ?? 'unknown'} s; sign-in ${r.signedIn ? 'ok' : 'failed'}; ` +
      `known record ${r.knownRecord ? 'ok' : 'failed'}; ${r.lostOlder} of ${r.ackedOlder} acknowledged writes older than dataUpTo lost ` +
      `(${r.lostNewer} newer lost; data up to ${r.dataUpTo ?? 'unknown'})`,
  };
}

/** KSB3 of a planned switch back; `ackedBefore`: the writes acknowledged before the pause, on B. */
export function ksb3Verdict(r, limits = LIMITS) {
  const reasons = [];
  if (r.switchCode !== 0) reasons.push(`the planned switch exited with ${r.switchCode}`);
  if (!(typeof r.pauseSeconds === 'number' && r.pauseSeconds <= limits.pauseSeconds)) {
    reasons.push(`pause ${r.pauseSeconds ?? 'unknown'} s, over ${limits.pauseSeconds} s`);
  }
  if (!(r.ackedBefore > 0)) reasons.push('no write acknowledged before the pause to check');
  if (r.lost !== 0) reasons.push(`${r.lost} acknowledged write(s) lost`);
  return {
    value: r.pauseSeconds ?? null,
    pass: reasons.length === 0,
    reasons,
    text: `planned switch back: pause ${r.pauseSeconds ?? 'unknown'} s (fence to hosting); ${r.lost} of ${r.acked} acknowledged writes lost`,
  };
}

/** A reading that the run did not reach. */
export function notMeasured(reason) {
  const why = String(reason).replace(/\s+/g, ' ').trim().slice(0, 300);
  return { value: null, pass: false, reasons: [`not measured: ${why}`], text: 'no reading' };
}

/** The pause of a planned switch's state: from the start of `fence` to the end of `hosting`, in s. */
export function pauseOf(state) {
  const stages = state?.stages ?? [];
  const fence = stages.find((s) => s.id === 'fence');
  const hosting = stages.find((s) => s.id === 'hosting');
  if (!fence || !hosting) return null;
  const ms = Date.parse(hosting.finishedAt) - Date.parse(fence.startedAt);
  return Number.isFinite(ms) ? seconds(ms) : null;
}

/** The docs/KPI_LOG.md row of one reading. */
export function kpiRow(id, date, tag, reading) {
  const cell = (s) => String(s).replaceAll('|', '/');
  const note = reading.pass ? 'target met' : `target missed: ${reading.reasons.join('; ')}`;
  return `| ${date} | ${tag} | ${id} | ${cell(reading.text)} | ${cell(note)}; pnpm rehearse:standby on two private clusters |`;
}

/** The exit code of a run: 1 after a failed check, or with `--gate` when a reading is not a pass. */
export function exitCodeOf({ failed, entries, argv }) {
  if (failed) return 1;
  return entries.some((entry) => gateExit(entry, argv) === 1) ? 1 : 0;
}

// ---------- the run ----------

/** Cleans every line and reading of the run; the clusters' passwords join it once they are known. */
let clean = standbyCleaner();

function say(line) {
  console.log(clean(`rehearse:standby ${line}`));
}

function check(name, ok, detail = '') {
  say(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) throw new Error(`check failed: ${name}`);
}

/** The ids of `ids` present in `tenant.records_v2` of `cluster` (as its superuser). */
async function presentIds(cluster, ids) {
  const present = new Set();
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    for (const id of chunk)
      if (!UUID.test(id)) throw new Error(`not a record id: ${id.slice(0, 40)}`);
    if (chunk.length === 0) continue;
    const rows = await cluster.query(
      'erp',
      `select id::text as id from tenant.records_v2 where id = any('{${chunk.join(',')}}'::uuid[])`,
    );
    for (const row of rows) present.add(row.id);
  }
  return present;
}

/** The lowest epoch of the change feed among the active tenants of `cluster`, and how many there are. */
async function feedEpochs(cluster) {
  const [row] = await cluster.query(
    'erp',
    `select min(coalesce(e.epoch, 1))::int as min, count(*)::int as tenants
       from platform.tenants t left join tenant.change_feed_epoch e on e.tenant_id = t.id
      where t.status = 'active'`,
  );
  return row;
}

function runSeed(env) {
  const r = spawnSync('pnpm', ['seed', '--urls-from-env'], {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n');
  if (r.status !== 0) {
    for (const line of out.slice(-20)) console.error(clean(`  seed: ${line}`));
  }
  return { ok: r.status === 0, lines: out.length };
}

/** The watcher in this process, every 2 s, its JSON lines kept. */
function startWatcher(config) {
  const lines = [];
  const stop = new AbortController();
  const done = standbyWatch(config, {
    intervalSeconds: WATCH_INTERVAL_SECONDS,
    log: (line) => lines.push(line),
    signal: stop.signal,
  });
  return {
    lines,
    async stop() {
      stop.abort();
      return done;
    },
  };
}

async function waitStreaming(config, label) {
  const [pair] = config.pairs;
  return waitFor(
    async () => (await standbyStatus(pair, { clean: config.clean })).state === 'streaming',
    {
      timeoutMs: WAIT_MS,
      intervalMs: 250,
      label,
    },
  );
}

/** A switch through `runSwitch`, its lines printed indented; `{ code, state, seconds }`. */
async function switchOver({ mode, env, statePath, hosting }) {
  const targets = readTargets().filter((t) => TARGET_NAMES.includes(t.name));
  const started = Date.now();
  const code = await runSwitch({
    argv: [`--${mode}`, '--confirm', 'main', '--state', statePath, '--driver', 'local'],
    env,
    targets,
    hosting,
    root,
    log: (line) => console.log(`  ${line}`),
  });
  let state = null;
  try {
    state = JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    // not written: the switch stopped before its first stage finished
  }
  return { code, state, seconds: seconds(Date.now() - started) };
}

async function run(ctx) {
  const { readings } = ctx;
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  const inbox = join(WORK, 'inbox');
  const base = rehearsalBase(process.env);

  // 1. Two clusters, migrated, seeded, B the standby of A.
  let t = Date.now();
  const pair = await startPair();
  ctx.pair = pair;
  const { a, b } = pair;
  clean = standbyCleaner({
    ...process.env,
    STANDBY_PAIR_URLS: ['migrator', 'client', 'admin', 'ops', 'dispatch', 'replicator']
      .flatMap((role) => [`a=${a.url('erp', role)}`, `b=${b.url('erp', role)}`])
      .join(','),
  });
  check('two private clusters started and migrated', true, `${seconds(Date.now() - t)} s`);
  const forward = { ...base, ...pair.primaryEnv, ...standbyVarsOf(a, b) };
  const migrateLines = [];
  const migrated = await standbyMigrate({ env: forward, log: (l) => migrateLines.push(l) });
  const firstAt = migrateLines.findIndex((l) => l.includes('migrating the standbys first'));
  const thenAt = migrateLines.findIndex((l) => l.includes('migrating the primaries'));
  check(
    'standby:migrate migrated B before A and synced the pair',
    migrated === 0 && firstAt >= 0 && thenAt > firstAt && migrateLines.at(-1).includes(': ok,'),
    migrated === 0 ? migrateLines.at(-1) : migrateLines.slice(-3).join(' / '),
  );
  t = Date.now();
  const seeded = runSeed({
    ...base,
    ...apiEnvOf(a),
    APP_ENV: 'development',
    FAKE_INBOX_DIR: inbox,
  });
  check('pnpm seed --urls-from-env seeded A', seeded.ok, `${seconds(Date.now() - t)} s`);
  const forwardConfig = loadStandbyConfig(forward);
  t = Date.now();
  const init = await standbyInit(forwardConfig, { log: () => {}, timeoutMs: INIT_MS });
  await waitStreaming(forwardConfig, 'B to stream A');
  check(
    'standby:init: B streams A',
    init[0]?.outcome === 'created',
    `${init[0]?.outcome}, ${seconds(Date.now() - t)} s`,
  );

  // 2. The API in this process against A; the known record; the load and the watcher.
  for (const name of Object.keys(process.env)) {
    if (name.includes('DATABASE_URL')) delete process.env[name];
  }
  Object.assign(process.env, apiEnvOf(a), {
    APP_ENV: 'development',
    APP_DOMAIN,
    FAKE_INBOX_DIR: inbox,
    ADMIN_AUTH_SECRET: process.env.ADMIN_AUTH_SECRET || LOCAL_ADMIN_AUTH_SECRET,
  });
  // With the tsconfig of the dev stack: `react-jsx`, which the sign-in email templates need.
  const { tsImport } = await import('tsx/esm/api');
  const tsOptions = {
    parentURL: import.meta.url,
    tsconfig: join(root, 'tools', 'dev', 'tsconfig.json'),
  };
  const { testApp, signInAs } = await tsImport('../../packages/server/src/testing.ts', tsOptions);
  const { adminTestApp } = await tsImport('../../packages/server-admin/src/testing.ts', tsOptions);
  const app = testApp();
  const staff = adminTestApp({ session: null });
  const healthFetch = (url, init = {}) => {
    const target = new URL(url).hostname.startsWith('admin.') ? staff : app;
    return target.fetch(new Request(url, { method: 'GET', signal: init.signal }));
  };
  const health = await app.as(null, HOST).get('/api/health');
  check('/api/health answers 200 against A', health.status === 200, `status ${health.status}`);

  const sessionA = await signInAs(EMAIL, HOST);
  const clientA = app.as(sessionA, HOST);
  const resolved = await clientA.call('config.resolved');
  const company = resolved.data?.config?.recordTypes?.find((type) => type.key === 'company');
  check(
    'config.resolved names the record type company',
    Boolean(company),
    `status ${resolved.status}`,
  );
  const listed = await clientA.call('records.list', { typeId: company.id, limit: 1 });
  const known = listed.data?.rows?.[0];
  check(
    'a known record is read on A',
    listed.status === 200 && Boolean(known?.id),
    `status ${listed.status}`,
  );
  const knownOnA = await clientA.call('records.get', { typeId: company.id, id: known.id });
  check('records.get of the known record answers 200 on A', knownOnA.status === 200);
  check(
    'the id check finds the known record on A',
    (await presentIds(a, [known.id])).has(known.id),
  );

  const acked1 = [];
  const states1 = [
    await prepare(loadSession(clientA, { host: HOST, email: EMAIL, acked: acked1 })),
  ];
  const watch1 = startWatcher(forwardConfig);
  ctx.watchers.push(watch1);
  const load1 = createLoad(states1, { rate: LOAD_RATE, label: 'standby rehearsal on A' });
  ctx.loads.push(load1);
  load1.start();
  await new Promise((done) => setTimeout(done, LOAD_MS));
  const watched1 = await watch1.stop();
  check('the watcher ran every 2 s', watched1 === 0, `${watch1.lines.length} line(s)`);
  readings.KSB1 = ksb1Verdict(lagSamples(watch1.lines));

  // 3. A is lost under the load; the disaster switch to B.
  await a.kill();
  const stats1 = await load1.stop();
  check(
    'A killed under the write load (pg_ctl stop -m immediate)',
    acked1.length > 0,
    `${stats1.total} requests, ${stats1.failed} failed, ${acked1.length} records created and acknowledged`,
  );
  const disaster = await switchOver({
    mode: 'disaster',
    env: {
      ...forward,
      ...switchVars(b),
      APP_DOMAIN,
      STANDBY_AFTER_SWITCH: DEFAULT_AFTER_SWITCH,
    },
    statePath: join(WORK, 'disaster.json'),
    hosting: { local: repointer(), healthFetch },
  });
  const report1 = disaster.state ? reportOf(disaster.state) : null;
  const dataUpTo = disaster.state?.dataUpTo?.main ?? null;
  let signedIn = false;
  let knownRecord = false;
  let clientB = null;
  let lost1 = { older: acked1.map((x) => x.id), newer: [] };
  if (disaster.code === 0) {
    const afterRan = disaster.state.stages.find((s) => s.id === 'after')?.result ?? {};
    const epochsB = await feedEpochs(b);
    check(
      'stage after ran pnpm jobs:rebuild, pnpm jobs:rebuild --staff and pnpm feed:reset against B',
      Object.values(afterRan).filter((r) => r.result === 'ran').length === 3 && epochsB.min === 2,
      `${Object.entries(afterRan).map(([entry, r]) => `${entry}: ${r.result}`)}; feed epoch ${epochsB.min} of ${epochsB.tenants} tenant(s)`,
    );
    check(
      'the driver local pointed the API at B',
      process.env.CLIENT_TENANT_DATABASE_URL === b.url('erp', 'client') &&
        process.env.ADMIN_PLATFORM_DATABASE_URL === b.url('erp', 'admin') &&
        process.env.OPS_TENANT_DATABASE_URL === b.url('erp', 'ops'),
    );
    try {
      const sessionB = await signInAs(EMAIL, HOST);
      clientB = app.as(sessionB, HOST);
      signedIn = true;
    } catch (e) {
      say(`FAIL sign-in on B (${e.message})`);
    }
    if (clientB) {
      const got = await clientB.call('records.get', { typeId: company.id, id: known.id });
      knownRecord =
        got.status === 200 &&
        got.data?.id === known.id &&
        got.data?.version === knownOnA.data.version &&
        isDeepStrictEqual(got.data?.values, knownOnA.data.values);
    }
    lost1 = splitLost(
      acked1,
      await presentIds(
        b,
        acked1.map((x) => x.id),
      ),
      dataUpTo,
    );
  }
  readings.KSB2 = ksb2Verdict({
    switchCode: disaster.code,
    stagesSeconds: report1?.totalSeconds ?? null,
    signedIn,
    knownRecord,
    ackedOlder: ackedAround(acked1, dataUpTo).before,
    lostOlder: lost1.older.length,
    lostNewer: lost1.newer.length,
    dataUpTo,
  });
  check(
    'the disaster switch finished',
    disaster.code === 0,
    `exit ${disaster.code}, ${disaster.seconds} s`,
  );
  check('sign-in on B', signedIn);
  check('the known record read back on B', knownRecord);

  // 4. A comes back, is cleaned, becomes the standby of B; the planned switch back under load.
  await a.restart();
  const cleanupLines = [];
  const cleaned = await runCleanup({
    argv: ['--old-primary', 'main'],
    env: forward,
    log: (l) => cleanupLines.push(l),
  });
  check('standby:cleanup --old-primary main', cleaned === 0, cleanupLines.at(-1));
  const back = { ...base, ...pair.standbyEnv, ...standbyVarsOf(b, a) };
  const backConfig = loadStandbyConfig(back);
  t = Date.now();
  const rebuilt = await standbyInit(backConfig, {
    rebuild: true,
    log: () => {},
    timeoutMs: INIT_MS,
  });
  await waitStreaming(backConfig, 'A to stream B');
  check(
    'standby:init --rebuild: A streams B',
    rebuilt[0]?.outcome === 'rebuilt',
    `${rebuilt[0]?.outcome}, ${seconds(Date.now() - t)} s`,
  );
  const keptOnB = acked1.filter((x) => !lost1.older.includes(x.id) && !lost1.newer.includes(x.id));
  const keptIds = keptOnB.map((x) => x.id);
  const onA = await presentIds(a, keptIds);
  check(
    'every acknowledged write B held is on A again',
    keptIds.every((id) => onA.has(id)),
    `${onA.size} of ${keptIds.length}`,
  );

  const acked2 = [];
  const states2 = [
    await prepare(loadSession(clientB, { host: HOST, email: EMAIL, acked: acked2 })),
  ];
  const watch2 = startWatcher(backConfig);
  ctx.watchers.push(watch2);
  const load2 = createLoad(states2, { rate: LOAD_RATE, label: 'standby rehearsal on B' });
  ctx.loads.push(load2);
  load2.start();
  await new Promise((done) => setTimeout(done, LEAD_MS));
  const planned = await switchOver({
    mode: 'planned',
    env: {
      ...back,
      ...switchVars(a),
      APP_DOMAIN,
      STANDBY_AFTER_SWITCH: DEFAULT_AFTER_SWITCH,
    },
    statePath: join(WORK, 'planned.json'),
    hosting: { local: repointer(), healthFetch },
  });
  await new Promise((done) => setTimeout(done, TAIL_MS));
  const stats2 = await load2.stop();
  const watched2 = await watch2.stop();
  const stageOf = (id) => planned.state?.stages.find((s) => s.id === id);
  const around = ackedAround(
    acked2,
    stageOf('fence')?.startedAt ?? null,
    stageOf('hosting')?.finishedAt ?? null,
  );
  // After a switch that stopped half-way the reading KSB3 and the check below it name the cause.
  check(
    'the write load on B ran through the switch back',
    planned.code !== 0 || (around.before > 0 && around.after > 0),
    `${stats2.total} requests, ${stats2.failed} failed (the pause), ${acked2.length} records created and acknowledged, ${around.before} before the pause and ${around.after} after it`,
  );
  const epochsA = await feedEpochs(a);
  check(
    'pnpm feed:reset raised every feed epoch again on A',
    planned.code !== 0 || (epochsA.min === 3 && epochsA.tenants > 0),
    `feed epoch ${epochsA.min} of ${epochsA.tenants} tenant(s)`,
  );
  check('the watcher ran during the switch back', watched2 === 0, `${watch2.lines.length} line(s)`);
  const onA2 = await presentIds(
    a,
    acked2.map((x) => x.id),
  );
  const lost2 = acked2.filter((x) => !onA2.has(x.id)).length;
  readings.KSB3 = ksb3Verdict({
    switchCode: planned.code,
    pauseSeconds: pauseOf(planned.state),
    acked: acked2.length,
    ackedBefore: around.before,
    lost: lost2,
  });
  check(
    'the planned switch back finished',
    planned.code === 0,
    `exit ${planned.code}, ${planned.seconds} s`,
  );
  check(
    'the driver local pointed the API at A again',
    process.env.CLIENT_TENANT_DATABASE_URL === a.url('erp', 'client') &&
      process.env.ADMIN_PLATFORM_DATABASE_URL === a.url('erp', 'admin'),
  );
  const servedByA = await waitFor(
    async () => {
      const got = await clientB.call('records.get', { typeId: company.id, id: known.id });
      return got.status === 200 && got.data?.id === known.id;
    },
    { timeoutMs: WAIT_MS, intervalMs: 500, label: 'the API to read the known record on A' },
  );
  check('the API reads the known record on A after the switch back', servedByA);
}

async function cleanUp(ctx) {
  for (const w of ctx.watchers) await w.stop().catch(() => {});
  for (const l of ctx.loads) await l.stop().catch(() => {});
  try {
    await ctx.pair?.stop();
  } finally {
    await stopAll();
  }
  rmSync(WORK, { recursive: true, force: true });
}

async function main(argv) {
  const options = parseRehearseArgs(argv);
  if (!options) return 2;
  const started = Date.now();
  const ctx = { readings: {}, watchers: [], loads: [], pair: undefined };
  let failure;
  try {
    await run(ctx);
  } catch (e) {
    failure = e;
    console.error(errorText(e, clean));
  }
  try {
    await cleanUp(ctx);
  } catch (e) {
    console.error(clean(`rehearse:standby the clean-up failed: ${e.message}`));
    failure ??= e;
  }
  const total = seconds(Date.now() - started);
  const entries = [];
  const date = new Date().toISOString().slice(0, 10);
  const tag = stepTag(root);
  for (const id of KSB_IDS) {
    const reading =
      ctx.readings[id] ?? notMeasured(clean(failure?.message ?? 'the run ended early'));
    say(
      `${id} ${reading.value ?? 'none'}: ${reading.pass ? 'target met' : `target missed (${reading.reasons.join('; ')})`}; ${reading.text}`,
    );
    entries.push(
      writeReading(id, {
        value: reading.value,
        target: KSB_TARGETS[id],
        pass: reading.pass,
        detail: reading.pass ? reading.text : `${reading.text}; ${reading.reasons.join('; ')}`,
      }),
    );
    if (options.log) logRow(root, kpiRow(id, date, tag, reading));
  }
  if (options.log) say('rows KSB1, KSB2 and KSB3 appended to docs/KPI_LOG.md');
  say(`total ${total} s`);
  let failed = Boolean(failure);
  if (!failed && total > LIMITS.runSeconds) {
    say(`FAIL the run took ${total} s, over ${LIMITS.runSeconds} s`);
    failed = true;
  }
  const code = exitCodeOf({ failed, entries, argv });
  say(code === 0 ? 'done' : 'failed');
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await main(process.argv.slice(2)));
}
