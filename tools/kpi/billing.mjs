// `pnpm kpi:billing [--gate]`: KB1 to KB3, the KPIs of track T06B (autobuild/SPEC.md "KPIs of
// this track"; docs/design/part-06.md section 9), measured against the real code. Built on the
// pattern of `pnpm kpi:jobs` (tools/kpi/jobs.mjs): its own database, real worker processes, SIGKILL,
// readings from rows.
//
//  1. Database `erp_billing_kpi` is dropped, created and migrated (`pnpm db:migrate` with its
//     URLs). Every child is `node --import tsx tools/kpi/billing-worker.ts <mode>` with the local
//     test environment (.env.test) pointed at that database and a fake inbox of the run.
//  2. KB1 plan change: the Stripe stand-in, a tenant paying `standard` with
//     `billing.self_service`, two more plans with prices at the stand-in. The plan is changed once
//     through `billing.change` and once by a `customer.subscription.updated` the stand-in sends;
//     each time a process of its own (a server that never hears of the change, primed before it)
//     asks `me.get` once a second until the new plan's feature shows. Value: the larger time, s;
//     target <= 60 s. The same rig then times a card-less trial signup (`signup.start`, the code
//     of the fake inbox, `signup.verify`, `signup.status` until the hand-off) against K5's targets
//     (information for K5, written in KB3's detail and a `KB-trial` row of docs/KPI_LOG.md).
//  3. KB2 states: the stage matrix, the states, the staff matrix and the billing-role cases
//     (`KB2_FILES`) run with Vitest's JSON reporter (`pnpm test:contract`, as K1 runs its suite);
//     the value is the share of passing cases, a file that failed to load counting as one failed
//     case. The detail gives the counts per file and K2 as "record matrices <K2> + track rows N/N".
//  4. KB3 reminders: 200 tenants (`KB3_PAST` of them set before the migration statement, the rest
//     in waves during the sweeps) spread over the policy's cases (`CASES`: a failed payment 0 to 13
//     days ago, restricted, shut, card-less trials ending in 7 and 1 days, ended, closed; a cancelled
//     subscription: that runs, that is over and held until its customer is told, that is over and open
//     until a day, that is over and shut). Before
//     the first sweep the existing-tenant statements of 0641 and 0644 run as the migration ran them
//     (one transaction: the stored states, then every notice due then inserted as sent). The sweep
//     runs 50 times (one process, a clock that moves ten minutes per run) while the worker that
//     sends `billing.notice` is killed with SIGKILL 5 times at random moments while notices are
//     open (within half a second of a sweep that claimed notices, once the worker sent one) and
//     started again.
//     Readings: per notice, the claims (`billing.notice` audit rows) and the fake provider's
//     messages per notice key and recipient (each message found through its idempotency marker).
//
// Writes KB1, KB2 and KB3 into autobuild/kpi.json and a row each (and the `KB-trial` row) into
// docs/KPI_LOG.md (step from KB_STEP, default T06BS12). Exits 0 once measured; with `--gate`, 1 when
// a reading misses its target. Exits 1 without a reading when the measurement itself broke (too
// few tenants, sweeps or landed kills, no result). Removes its database, inbox folders and
// processes at the end, also on SIGINT and SIGTERM.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { PROVISION_MAX_S, SIGNUP_MAX_S } from './k5.mjs';
import { AUDIT_ALL, isMain, OUTBOX_ALL, readKpi, repoRoot, writeReading } from './lib.mjs';

export const DATABASE = 'erp_billing_kpi';
export const KB1_MAX_S = 60;
export const KB2_FILES = [
  'packages/server/test/billing-stage/states.test.ts',
  'packages/server/test/billing-stage/matrix.test.ts',
  'packages/server-admin/test/staff-roles/matrix.test.ts',
  'packages/server/test/billing/self-service.test.ts',
  'packages/server/test/billing/checkout-tenant.test.ts',
  'packages/server/test/isolation/billing.test.ts',
];
export const TENANTS = 200;
export const SWEEPS = 50;
export const KILLS = 5;
/** The cases of KB3 (tools/kpi/billing-worker.ts `billingOf`). */
export const CASES = [
  ...Array.from({ length: 14 }, (_, d) => `pd${d}`),
  'restricted',
  'shut',
  'trial7',
  'trial1',
  'trialEnded',
  'closed',
  'ending',
  'endedHeld',
  'endedOpen',
  'ended',
];
/** Tenants set before the migration statement (each case at least once); the others come in waves. */
export const KB3_PAST = 40;
/** The sweeps that bring a wave of tenants (the rest find what is left). */
export const WAVES = 40;

export const TARGETS = {
  KB1: "the new plan's features within 60 s of billing.change and of the webhook",
  KB2: '100% of the stage matrix, states, staff matrix and billing-role cases',
  KB3: '200 tenants, 50 sweeps, worker killed 5 times: each notice claimed and mailed once, 0 for the past, 0 unsent',
};

const WORKER_FILE = join(repoRoot, 'tools', 'kpi', 'billing-worker.ts');
/** How long a poller asks before it gives up (the time then counts as the reading). */
const POLL_TIMEOUT_MS = 90_000;
/** How long the last worker may take to send what is left after the last sweep. */
const DRAIN_WAIT_MS = 240_000;
const SWEEP_GAP_MS = 1500;
/** A kill falls at a random moment within this time of a sweep that claimed notices. */
const KILL_WINDOW_MS = 500;

const seconds = (ms) => Math.round(ms / 10) / 100;

// ---------------------------------------------------------------------------------------------
// The readings (pure).

/**
 * KB1. `changeMs`, `webhookMs`: the time from the change to the features showing in the other
 * process; null when they never showed (then `waitedMs` counts). Throws without both times.
 */
export function kb1Reading({ changeMs, webhookMs, waitedMs = POLL_TIMEOUT_MS, extra = '' }) {
  if (changeMs === undefined || webhookMs === undefined) {
    throw new Error('KB1: a change was not measured');
  }
  const times = [changeMs ?? waitedMs, webhookMs ?? waitedMs];
  if (times.some((t) => !Number.isFinite(t) || t < 0)) {
    throw new Error(`KB1: unusable times ${JSON.stringify(times)}`);
  }
  const value = seconds(Math.max(...times));
  const pass = changeMs !== null && webhookMs !== null && value <= KB1_MAX_S;
  const shown = (ms) => (ms === null ? `not within ${seconds(waitedMs)} s` : `${seconds(ms)} s`);
  const detail =
    `billing.change -> features ${shown(changeMs)}, customer.subscription.updated -> features ` +
    `${shown(webhookMs)} (me.get once a second in another process, its tenant state cached)${extra}`;
  return { value, pass, detail };
}

/**
 * KB2 from a Vitest JSON report: per file of `files` the passed and all cases; a file missing from
 * the report or that failed to load counts as one failed case; skipped cases are not passed.
 * `k2` is the K2 reading of autobuild/kpi.json (its value in %). Throws without a report.
 */
export function kb2Reading({ report, files = KB2_FILES, k2 }) {
  if (!report || !Array.isArray(report.testResults)) throw new Error('KB2: no test report');
  const perFile = files.map((file) => {
    const found = report.testResults.find((r) => String(r.name).endsWith(file));
    const results = found?.assertionResults ?? [];
    const loadFailed =
      !found ||
      (found.status === 'failed' && results.every((a) => a.status !== 'failed')) ||
      results.length === 0;
    const passed = results.filter((a) => a.status === 'passed').length;
    const total = results.length + (loadFailed ? 1 : 0);
    return { file, passed, total, loadFailed };
  });
  const passed = perFile.reduce((s, f) => s + f.passed, 0);
  const total = perFile.reduce((s, f) => s + f.total, 0);
  if (total === 0) throw new Error('KB2: no case ran');
  const value = Math.floor((passed / total) * 10000) / 100;
  const pass = passed === total;
  const k2Text =
    k2 && k2.value !== null && k2.value !== undefined
      ? `record matrices ${k2.value} %`
      : 'record matrices not measured';
  const detail =
    `${passed} of ${total} cases pass: ` +
    perFile
      .map((f) => `${f.file} ${f.passed}/${f.total}${f.loadFailed ? ' (failed to load)' : ''}`)
      .join(', ') +
    `; K2: ${k2Text} + track rows ${passed}/${total}`;
  return { value, pass, detail, perFile };
}

/** The idempotency key of a recipient's mail of a notice (`billingNoticeMailKey`). */
export const mailKey = (tenantId, key, userId) => `billing-notice:${tenantId}:${key}:${userId}`;

/**
 * KB3. `notices`: per notice of the measured tenants `{ tenantId, key, kind, past, claims,
 * attempts, sent }` (`past`: inserted by the migration statement); `recipients`: tenant id to the
 * addresses its notices go to; `mails`: per message of the fake provider to a measured tenant
 * `{ tenantId, key, to }` (`key` null when no notice's mail key leads to it); `kills`: the kills,
 * `{ pid, gone, done, left }`. Throws when the run is too small to judge.
 */
export function kb3Reading({ tenants, sweeps, kills, notices, recipients, mails, extra = '' }) {
  if (tenants < TENANTS) throw new Error(`KB3 had ${tenants} tenants, fewer than ${TENANTS}`);
  if (sweeps < SWEEPS) throw new Error(`KB3 ran the sweep ${sweeps} times, fewer than ${SWEEPS}`);
  const landed = kills.filter((k) => k.gone === true && k.done > 0 && k.left > 0);
  if (landed.length < KILLS) {
    throw new Error(
      `KB3 landed ${landed.length} kills of a working worker with work left, fewer than ${KILLS}`,
    );
  }
  const claimedNotices = notices.filter((n) => !n.past && n.claims > 0);
  if (claimedNotices.length === 0) throw new Error('KB3: no notice was claimed');
  const byNotice = new Map();
  for (const m of mails) {
    const id = `${m.tenantId}|${m.key}|${String(m.to).toLowerCase()}`;
    byNotice.set(id, (byNotice.get(id) ?? 0) + 1);
  }
  const known = new Set(notices.map((n) => `${n.tenantId}|${n.key}`));
  let twice = 0;
  let duplicates = 0;
  let missing = 0;
  let past = 0;
  let unsent = 0;
  let unclaimed = 0;
  const missingKeys = [];
  for (const n of notices) {
    if (!n.sent) unsent += 1;
    const tos = recipients[n.tenantId] ?? [];
    const counts = tos.map((to) => byNotice.get(`${n.tenantId}|${n.key}|${to.toLowerCase()}`) ?? 0);
    const mailed = counts.reduce((s, c) => s + c, 0);
    if (n.past) {
      past += mailed;
      if (n.claims > 0) twice += n.claims;
      continue;
    }
    if (n.claims > 1 || n.attempts > 1) twice += Math.max(n.claims, n.attempts) - 1;
    if (n.claims === 0) {
      // An older reminder day the claim inserted as sent: never mailed.
      unclaimed += mailed;
      continue;
    }
    for (const c of counts) {
      if (c === 0) {
        missing += 1;
        missingKeys.push(
          `${n.key}${n.marker === 'lost' ? ' (provider marker without message)' : ''}`,
        );
      }
      if (c > 1) duplicates += c - 1;
    }
  }
  const stray = mails.filter((m) => m.key === null || !known.has(`${m.tenantId}|${m.key}`)).length;
  const value = {
    notices: claimedNotices.length,
    twice,
    duplicates,
    past,
    unsent,
    missing,
    stray: stray + unclaimed,
  };
  const pass =
    twice === 0 &&
    duplicates === 0 &&
    past === 0 &&
    unsent === 0 &&
    missing === 0 &&
    value.stray === 0;
  const pids = landed.map((k) => `${k.pid} (${k.done} sent, ${k.left} open)`).join(', ');
  const detail =
    `${tenants} tenants, ${sweeps} sweeps, ${landed.length} kills with SIGKILL of a worker that had ` +
    `sent notices while notices were open: ${pids}; ${claimedNotices.length} notices claimed and ` +
    `${mails.length} mails; ${twice} claimed twice, ${duplicates} mails twice per notice key and ` +
    `recipient, ${missing} recipients without their mail, ${past} mails for notices before the ` +
    `migration (${notices.filter((n) => n.past).length} notices), ${unsent} left unsent, ` +
    `${value.stray} mails of no claimed notice` +
    (missingKeys.length ? ` (without mail: ${missingKeys.slice(0, 10).join(', ')})` : '') +
    extra;
  return { value, pass, detail };
}

/** The card-less trial signup against K5's targets (information, not a gate). */
export function trialReading({ signupMs, provisionMs }) {
  const pass = signupMs / 1000 <= SIGNUP_MAX_S && provisionMs / 1000 <= PROVISION_MAX_S;
  return {
    pass,
    detail:
      `card-less trial signup ${seconds(signupMs)} s (signup.start, code, signup.verify, hand-off), ` +
      `provisioning ${seconds(provisionMs)} s; K5's targets signup <= ${SIGNUP_MAX_S} s, ` +
      `provisioning <= ${PROVISION_MAX_S} s: ${pass ? 'inside' : 'outside'}`,
  };
}

/** The test environment of the children, pointed at the measurement's database. */
export function billingDbEnv(base = {}) {
  const env = { ...base };
  for (const [role, password] of [
    ['client', 'erp_client_local'],
    ['admin', 'erp_admin_local'],
    ['ops', 'erp_ops_local'],
    ['migrator', 'erp_migrator_local'],
  ]) {
    const url = `postgres://erp_${role}:${password}@localhost:5432/${DATABASE}`;
    env[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url;
    env[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url;
  }
  env.DISPATCH_TENANT_DATABASE_URL = `postgres://erp_dispatch:erp_dispatch_local@localhost:5432/${DATABASE}`;
  return env;
}

/** The statements of a migration file from the line that starts with `marker` to its end. */
export function statementsFrom(file, marker) {
  const text = readFileSync(file, 'utf8');
  const at = text.indexOf(marker);
  if (at < 0) throw new Error(`${file} has no "${marker}"`);
  return text.slice(at);
}

/** The cases of `n` tenants, round robin over `CASES`. */
export const casesFor = (n, offset = 0) =>
  Array.from({ length: n }, (_, i) => CASES[(i + offset) % CASES.length]);

/** `items` in `count` waves, as even as they go. */
export function wavesOf(items, count) {
  const waves = Array.from({ length: count }, () => []);
  for (const [i, item] of items.entries()) waves[i % count].push(item);
  return waves;
}

/**
 * The claims of KB3 per tenant and notice key (`billing.notice` audit rows) as one JSON array, from
 * both audit tables: a fresh database such as `erp_billing_kpi` writes `audit_log_v2` (track T11A).
 * `ids`: an SQL array of the tenants' ids.
 */
export const claimsQuery = (ids) =>
  `select coalesce(json_agg(json_build_object('tenantId', tenant_id, 'key', k, 'n', n)), '[]')
     from (select a.tenant_id, a.detail->>'key' as k, count(*) as n from ${AUDIT_ALL} a
            where a.action = 'billing.notice' and a.tenant_id = any(${ids})
            group by 1, 2) x`;

/**
 * The open `billing.notice` events of the tenants `ids` (an SQL array), in both outbox tables,
 * without those of the tenants `closed` (quoted ids joined by commas, or '').
 */
export const openEventsQuery = (ids, closed = '') =>
  `select count(*) from ${OUTBOX_ALL} o where o.topic = 'billing.notice' and o.processed_at is null
      and o.tenant_id = any(${ids})${closed ? ` and o.tenant_id::text not in (${closed})` : ''}`;

// ---------------------------------------------------------------------------------------------
// The run.

const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const log = (line) => console.log(`kpi:billing: ${line} (${since()})`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const children = new Set();
const scratch = [];

let baseEnv;
function childEnv(inbox) {
  if (!baseEnv) {
    const parsed = parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8'));
    baseEnv = billingDbEnv({ ...process.env, ...parsed });
    delete baseEnv.RESEND_API_KEY;
    delete baseEnv.STRIPE_SECRET_KEY;
    baseEnv.TSX_TSCONFIG_PATH = join(repoRoot, 'tools/dev/tsconfig.json');
  }
  return { ...baseEnv, FAKE_INBOX_DIR: inbox };
}

function spawnChild(mode, config, inbox) {
  const proc = spawn(
    process.execPath,
    ['--import', 'tsx', WORKER_FILE, mode, JSON.stringify(config ?? {})],
    { cwd: repoRoot, env: childEnv(inbox), stdio: ['pipe', 'pipe', 'pipe'] },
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
        if (echo(line)) console.log(`  [${mode} ${proc.pid}] ${line.slice(0, 300)}`);
      }
    });
  };
  take(proc.stdout, (line) => /^(KB_(CHANGED|TRIAL|SEEN|TIMEOUT)|worker\.)/.test(line));
  take(proc.stderr, () => true);
  const exited = new Promise((resolve) => {
    proc.once('exit', (code, signal) => {
      children.delete(proc);
      resolve({ code, signal });
    });
  });
  const send = (line) => proc.stdin.write(`${line}\n`);
  return { proc, pid: proc.pid, lines, exited, send };
}

async function until(what, probe, ms, every = 200) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s`);
    await sleep(every);
  }
}

/** The first line after `from` that starts with `prefix`, as JSON (or text); rejects when the child exits. */
async function lineOf(child, prefix, ms, from = 0) {
  return until(
    `${prefix} of pid ${child.pid}`,
    async () => {
      const line = child.lines.slice(from).find((l) => l.startsWith(prefix));
      if (line !== undefined) {
        const rest = line.slice(prefix.length).trim();
        try {
          return { value: JSON.parse(rest) };
        } catch {
          return { value: rest };
        }
      }
      if (child.proc.exitCode !== null || child.proc.signalCode !== null) {
        throw new Error(`pid ${child.pid} exited before ${prefix}`);
      }
      return null;
    },
    ms,
    50,
  ).then((r) => r.value);
}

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

function runCommand(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: 'inherit', env });
    children.add(child);
    child.once('exit', (code) => {
      children.delete(child);
      resolve(code ?? 1);
    });
  });
}

function dropDatabase() {
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`kpi:billing: could not drop ${DATABASE}: ${error.message}`);
  }
}

async function buildDatabase() {
  const ensure = await runCommand(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  if (ensure !== 0) throw new Error('tools/db/ensure.mjs failed');
  dropDatabase();
  psql(`create database ${DATABASE} owner erp_migrator`);
  const env = billingDbEnv({ ...process.env });
  const migrate = await runCommand('pnpm', ['db:migrate'], env);
  if (migrate !== 0) throw new Error(`\`pnpm db:migrate\` on ${DATABASE} failed`);
}

function newInbox(name) {
  const dir = mkdtempSync(join(tmpdir(), `kpi-billing-${name}-`));
  scratch.push(dir);
  return dir;
}

// ---------- KB1 and the trial ----------

async function featureTime(ready, feature, kb1, command, inbox) {
  const poller = spawnChild(
    'poll',
    { host: ready.host, cookie: ready.cookie, feature, timeoutMs: POLL_TIMEOUT_MS },
    inbox,
  );
  await lineOf(poller, 'KB_PRIMED', 120_000);
  const from = kb1.lines.length;
  kb1.send(command);
  const changed = await lineOf(kb1, 'KB_CHANGED', 120_000, from);
  if (changed.status !== 200) throw new Error(`KB1 ${command} answered ${changed.status}`);
  const seen = await until(
    `KB1 poller of ${command}`,
    async () => {
      const line = poller.lines.find((l) => l.startsWith('KB_SEEN') || l === 'KB_TIMEOUT');
      if (line) return line;
      if (poller.proc.exitCode !== null && poller.proc.exitCode !== 0) {
        throw new Error(`the poller of ${command} failed`);
      }
      return null;
    },
    POLL_TIMEOUT_MS + 30_000,
  );
  await poller.exited;
  if (seen === 'KB_TIMEOUT') return { ms: null, plan: changed.plan };
  const ms = Number(seen.slice('KB_SEEN '.length)) - changed.at;
  return { ms, plan: changed.plan };
}

async function measureKb1() {
  const inbox = newInbox('kb1');
  const kb1 = spawnChild('kb1', {}, inbox);
  try {
    const ready = await lineOf(kb1, 'KB_READY', 180_000);
    log(`KB1: a paying tenant on ${ready.host}; plans ${ready.plus} and ${ready.other}`);
    const change = await featureTime(ready, 'calendar.view', kb1, 'change', inbox);
    log(
      `KB1: billing.change to ${change.plan}: ${change.ms === null ? 'never' : `${change.ms} ms`}`,
    );
    const webhook = await featureTime(ready, 'records.history', kb1, 'webhook', inbox);
    log(`KB1: webhook to ${webhook.plan}: ${webhook.ms === null ? 'never' : `${webhook.ms} ms`}`);
    const from = kb1.lines.length;
    kb1.send('trial');
    const trial = await lineOf(kb1, 'KB_TRIAL', 180_000, from);
    kb1.send('exit');
    await kb1.exited;
    return {
      kb1: kb1Reading({ changeMs: change.ms, webhookMs: webhook.ms }),
      trial: trialReading(trial),
    };
  } finally {
    await stopChild(kb1);
  }
}

// ---------- KB2 ----------

function measureKb2() {
  const dir = newInbox('kb2');
  const outFile = join(dir, 'report.json');
  spawnSync('pnpm', ['test:contract', ...KB2_FILES, '--reporter=json', `--outputFile=${outFile}`], {
    cwd: repoRoot,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const report = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : null;
  return kb2Reading({ report, k2: readKpi().K2 });
}

// ---------- KB3 ----------

/** The messages of the fake inbox: id to address. */
function inboxMessages(dir) {
  const out = new Map();
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const m = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    out.set(String(m.id), String(m.to));
  }
  return out;
}

/**
 * The message id the fake provider stored for an idempotency key, or null. The marker is the
 * message itself (a hard link of it); a marker of an older fake held the id alone.
 */
function markerOf(dir, key) {
  const file = join(dir, '.keys', createHash('sha256').update(key, 'utf8').digest('hex'));
  if (!existsSync(file)) return null;
  const content = readFileSync(file, 'utf8').trim();
  try {
    const id = JSON.parse(content)?.id;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return content || null;
  }
}

async function startWorkerChild(inbox) {
  const child = spawnChild('worker', {}, inbox);
  await lineOf(child, `ready ${child.pid}`, 90_000);
  return child;
}

const unsentCount = (ids) =>
  count(
    `select count(*) from platform.billing_notices where sent_at is null and tenant_id = any(${ids})`,
  );

async function measureKb3() {
  const inbox = newInbox('kb3');
  const seeder = spawnChild(
    'seed',
    { past: casesFor(KB3_PAST), fresh: casesFor(TENANTS - KB3_PAST, 7) },
    inbox,
  );
  const tenants = await lineOf(seeder, 'KB_TENANTS', 600_000);
  await seeder.exited;
  if (!Array.isArray(tenants) || tenants.length !== TENANTS) {
    throw new Error(`seeded ${tenants?.length ?? 0} tenants, not ${TENANTS}`);
  }
  log(`KB3: ${tenants.length} tenants (${KB3_PAST} set before the migration statement)`);
  const ids = `array[${tenants.map((t) => `'${t.tenantId}'`).join(',')}]::uuid[]`;

  // The existing-tenant statements as the migration ran them, in one transaction.
  // One string through `psql -c` is one transaction; its output is that of the last statement.
  const migratedAt = psql(
    `${statementsFrom(join(repoRoot, 'packages/db/migrations/platform/0641_billing_state.sql'), '-- Existing tenants:')}
     ${statementsFrom(join(repoRoot, 'packages/db/migrations/platform/0644_billing_notices.sql'), '-- Notices for the past:')}
     select now();`,
    { db: DATABASE },
  )
    .split('\n')
    .filter(Boolean)
    .at(-1);
  const pastCount = count(
    `select count(*) from platform.billing_notices where tenant_id = any(${ids})`,
  );
  log(
    `KB3: the existing-tenant statements ran at ${migratedAt}: ${pastCount} notices for the past inserted as sent`,
  );

  const fresh = tenants.filter((t) => !t.past).map((t) => ({ tenantId: t.tenantId, case: t.case }));
  const sweeper = spawnChild('sweep', { waves: wavesOf(fresh, WAVES) }, inbox);
  const sweeps = [];
  const kills = [];
  let sweepsDone = false;
  let worker = await startWorkerChild(inbox);
  const doneOf = (child) => child.lines.filter((l) => l.startsWith('KB_DONE ')).length;
  const claimingSweeps = () => sweeps.filter((s) => s.claimed > 0).length;

  const sweepLoop = async () => {
    try {
      for (let i = 1; i <= SWEEPS; i++) {
        const from = sweeper.lines.length;
        sweeper.send('run');
        const result = await lineOf(sweeper, 'KB_SWEEP', 120_000, from);
        sweeps.push(result);
        if (result.failed > 0) log(`KB3: sweep ${i}: ${result.failed} notices failed`);
        await sleep(SWEEP_GAP_MS);
      }
    } finally {
      sweepsDone = true;
    }
  };

  const killLoop = async () => {
    while (kills.filter((k) => k.counted).length < KILLS) {
      const pid = worker.pid;
      // Wait for the worker's first sent notice, then a random moment.
      const did = await until(
        `worker ${pid} sends a notice`,
        async () => doneOf(worker) > 0 || (sweepsDone && unsentCount(ids) === 0 ? 'idle' : false),
        180_000,
      );
      if (did === 'idle') break;
      // A random moment while notices are open: a wave's few notices are sent within a second of
      // its sweep, so the moment is taken right after the next sweep that claimed notices (the
      // worker is about to take them, claiming or mailing them), not at any later moment.
      const seen = claimingSweeps();
      const next = await until(
        `a sweep with notices for worker ${pid}`,
        async () => claimingSweeps() > seen || (sweepsDone ? 'done' : false),
        180_000,
        20,
      );
      if (next === 'done' && unsentCount(ids) === 0) break;
      await sleep(Math.floor(Math.random() * KILL_WINDOW_MS));
      const left = unsentCount(ids);
      // A worker that had exited on its own before the kill is not a landed kill.
      const before = worker.proc.exitCode === null && worker.proc.signalCode === null;
      worker.proc.kill('SIGKILL');
      const { signal } = await worker.exited;
      const kill = {
        pid,
        gone: before && signal === 'SIGKILL' && !alive(pid),
        done: doneOf(worker),
        left,
      };
      kill.counted = kill.gone && kill.done > 0 && kill.left > 0;
      kills.push(kill);
      log(
        `KB3: kill ${kills.filter((k) => k.counted).length}${kill.counted ? '' : ' (does not count)'}: ` +
          `pid ${pid} killed with SIGKILL, ${kill.gone ? 'gone' : 'NOT gone'}, had sent ${kill.done} notices; ${left} open`,
      );
      worker = await startWorkerChild(inbox);
    }
  };

  await Promise.all([sweepLoop(), killLoop()]);
  log(
    `KB3: ${sweeps.filter((s) => s.ran).length} of ${sweeps.length} sweeps ran; waiting for the worker to send what is left`,
  );
  const t0 = Date.now();
  // The queue skips every job of a closed tenant (the sweep mailed those itself): their events stay open.
  const openEvents = () => {
    const closed = sql(
      `select coalesce(string_agg(quote_literal(id::text), ','), '') from platform.tenants where status = 'closed'`,
    );
    return count(openEventsQuery(ids, closed));
  };
  while (Date.now() - t0 < DRAIN_WAIT_MS && (unsentCount(ids) > 0 || openEvents() > 0)) {
    await sleep(2000);
  }
  // A few seconds more: a job that sent its mail and marked the notice may still be finishing.
  await sleep(3000);
  log(`KB3: ${unsentCount(ids)} notices unsent after ${Math.round((Date.now() - t0) / 1000)} s`);
  await stopChild(worker);
  sweeper.send('exit');
  await sweeper.exited;

  const notices = (
    json(
      `select coalesce(json_agg(json_build_object(
                'tenantId', n.tenant_id, 'key', n.key, 'kind', n.kind, 'attempts', n.attempts,
                'sent', n.sent_at is not null,
                'past', n.claimed_at <= '${migratedAt}'::timestamptz)), '[]')
         from platform.billing_notices n where n.tenant_id = any(${ids})`,
    ) ?? []
  ).map((n) => ({ ...n, claims: 0 }));
  const claims = json(claimsQuery(ids)) ?? [];
  for (const c of claims) {
    const n = notices.find((x) => x.tenantId === c.tenantId && x.key === c.key);
    if (n) n.claims = Number(c.n);
  }
  const recipients = Object.fromEntries(tenants.map((t) => [t.tenantId, [t.email]]));
  const userOf = Object.fromEntries(tenants.map((t) => [t.tenantId, t.userId]));
  const tenantOfAddress = new Map(tenants.map((t) => [t.email.toLowerCase(), t.tenantId]));
  const messages = inboxMessages(inbox);
  const attributed = new Map();
  for (const n of notices) {
    const id = markerOf(inbox, mailKey(n.tenantId, n.key, userOf[n.tenantId]));
    // `lost`: the fake provider claimed the key but holds no message for it.
    n.marker = id === null ? 'none' : messages.has(id) ? 'message' : 'lost';
    if (id && messages.has(id)) attributed.set(id, { tenantId: n.tenantId, key: n.key });
  }
  const mails = [];
  for (const [id, to] of messages) {
    const tenantId = tenantOfAddress.get(to.toLowerCase());
    if (!tenantId) continue;
    const a = attributed.get(id);
    mails.push({ tenantId, key: a && a.tenantId === tenantId ? a.key : null, to });
  }
  const claimedOf = (kind) => notices.filter((n) => n.kind === kind && n.claims > 0).length;
  const [ending, ended] = [claimedOf('ending'), claimedOf('ended')];
  if (ending === 0 || ended === 0) {
    throw new Error(
      `KB3 claimed ${ending} notices \`ending\` and ${ended} \`ended\`: both are measured`,
    );
  }
  return kb3Reading({
    tenants: tenants.length,
    sweeps: sweeps.filter((s) => s.ran).length,
    kills,
    notices,
    recipients,
    mails,
    extra: `; of a cancelled subscription ${ending} \`ending\` and ${ended} \`ended\``,
  });
}

// ---------- main ----------

async function stopAll() {
  await Promise.all(
    [...children].map(
      (proc) =>
        new Promise((resolve) => {
          if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
          proc.once('exit', resolve);
          proc.kill('SIGTERM');
          setTimeout(() => proc.kill('SIGKILL'), 20_000).unref();
        }),
    ),
  );
}

function cleanUp() {
  dropDatabase();
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
}

async function main() {
  const gate = process.argv.includes('--gate');
  const step = process.env.KB_STEP || 'T06BS12';
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const proc of children) proc.kill('SIGKILL');
      cleanUp();
      process.exit(1);
    });
  }
  let readings;
  let trial;
  try {
    log(`building ${DATABASE}`);
    await buildDatabase();
    const kb1 = await measureKb1();
    trial = kb1.trial;
    log(`KB1: ${kb1.kb1.detail}`);
    log(`trial: ${trial.detail}`);
    const KB2 = measureKb2();
    log(`KB2: ${KB2.detail}`);
    const KB3 = await measureKb3();
    KB3.detail += `; ${trial.detail}`;
    readings = { KB1: kb1.kb1, KB2, KB3 };
  } catch (error) {
    console.error(
      `kpi:billing: ${error instanceof Error ? error.message : error}; no reading recorded`,
    );
    await stopAll();
    cleanUp();
    process.exit(1);
  }
  await stopAll();
  cleanUp();
  const total = since();
  const date = new Date().toISOString().slice(0, 10);
  for (const [id, r] of Object.entries(readings)) {
    const shown = typeof r.value === 'object' ? JSON.stringify(r.value) : r.value;
    console.log(`${id}: ${shown}; ${r.detail}; target ${r.pass ? 'met' : 'missed'}`);
    writeReading(id, { value: r.value, pass: r.pass, detail: r.detail, target: TARGETS[id] });
    const reading =
      id === 'KB1'
        ? `${r.value} s (the larger of billing.change and the webhook)`
        : id === 'KB2'
          ? `${r.value} % (${r.detail.split(':')[0]})`
          : `${r.value.notices} notices: ${r.value.twice} claimed twice, ${r.value.duplicates} mails twice, ${r.value.past} for the past, ${r.value.unsent} unsent, ${r.value.missing} missing, ${r.value.stray} stray`;
    logRow(
      repoRoot,
      `| ${date} | ${step} | ${id} | ${reading} | ${r.pass ? 'target met' : 'target missed'}; pnpm kpi:billing (whole run ${total}) |`,
    );
  }
  logRow(
    repoRoot,
    `| ${date} | ${step} | KB-trial | ${trial.detail.split(';')[0]} | information for K5 (${trial.pass ? 'inside' : 'outside'} its targets); pnpm kpi:billing |`,
  );
  console.log(`kpi:billing: no ${DATABASE} database left; done in ${total}`);
  const missed = Object.values(readings).some((r) => !r.pass);
  process.exit(gate && missed ? 1 : 0);
}

if (isMain(import.meta.url)) await main();
