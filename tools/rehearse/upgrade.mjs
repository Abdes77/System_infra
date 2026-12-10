// pnpm rehearse:upgrade: a release goes out while people work (SPEC R51, KPI K4).
//
//  1. Database `erp_rehearsal` is rebuilt (dropped, migrated, seeded with its tenants in the old
//     form, storage 1: `pnpm seed --storage 1`); the seeded records are then made pre-T03 data
//     (T03S11): as the migrator, tenant by tenant, their `tenant.record_versions` and
//     `tenant.record_links` rows are deleted; their audit rows and reference values stay, so the
//     online steps 0300 and 0301 of step 6 have real work. In acme and in globex a whole-body
//     override of a page and of a role is published through the store
//     (tools/rehearse/overrides.ts); the online steps of earlier releases (every step before 0300:
//     0002, 0100, 0101) run to their end, as the release before left them
//     (tools/rehearse/online-earlier.ts); build A of the current tree is made and its API and files
//     are put behind the switch proxy (tools/rehearse/proxy.mjs).
//  2. The load (tools/rehearse/load.mjs) starts: mixed reads and writes as three seeded users,
//     at LOAD_RATE requests per second, until the end.
//  3. A browser session opens on build A and visits the dashboard only.
//  4. The rehearsal migration (tools/rehearse/migrations/9999_rehearsal.sql, an additive column)
//     is applied with `pnpm db:migrate`.
//  5. Build B (a later build id) is made and its API started; the proxy switches to B; A is sent
//     SIGTERM, answers its open requests and stops.
//  6. The online steps, under load: `pnpm db:online --target rehearsal` runs to its end, with
//     0300_record_versions and 0301_record_links (track T03: the history and the links of the
//     existing records; the rows each wrote, the `rows` of their maintenance audit rows, go into
//     `K4_RESULT` as `online.rows`), 0400 (configurations to rows, storage 2) and 0401 (whole-body
//     overrides to patches); the
//     steps of earlier releases are done since step 1 and skipped (their waits, such as the 60
//     seconds of 0101, would only keep the load going and grow the job backlog it leaves). The
//     rehearsal fails when a step failed, a tenant was reported as failed or skipped
//     (tools/rehearse/online.mjs), or afterwards a tenant is not in storage 2 with its overrides
//     as patches (`tools/config/storage.ts --check rows` and `--check patches`, and
//     `tools/rehearse/overrides.ts --verify`).
//  7. The old browser session edits a record and opens the deals board, a block it had not loaded.
//  8. Once the load made at least MIN_REQUESTS requests it stops; the totals are printed, with the
//     line `K4_RESULT {...}` for tools/kpi/k4.mjs.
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
// Exits 0 when the script ran to the end, whatever the failure count; 1 when a step of the
// rehearsal itself failed (no result line then).
import { fork, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { buildId, buildTimestamp } from '../build/build-id.mjs';
import { literal, psql } from '../db/lib.mjs';
import { freePorts, root } from '../dev/lib.mjs';
import { codeFor, hostRequest, inboxFor, sleep } from './lib.mjs';
import { earlierSteps, onlineProblems, REQUIRED_STEPS, readOnlineSteps } from './online.mjs';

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
/** The topics the load writes (packages/records/src/store/write.ts). */
export const TOPICS = ['record.created', 'record.updated'];
/** How long a worker may take to stop after SIGTERM, and the queue to empty after the load. */
const WORKER_STOP_MS = 30_000;
const SETTLE_MS = 90_000;

const PASSWORDS = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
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

const env = {
  ...process.env,
  ...rehearsalDbEnv(),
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

function run(command, args, extra = {}) {
  const r = spawnSync(command, args, { cwd: root, env: { ...env, ...extra }, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`"${command} ${args.join(' ')}" failed (${r.status})`);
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
async function runAsync(command, args) {
  const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' });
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

function startApi(name, id) {
  const child = track(
    spawn(process.execPath, ['--import', 'tsx', 'apps/client/server/index.ts'], {
      cwd: root,
      env: {
        ...env,
        PORT: String(API_PORT[name]),
        BUILD_ID: id,
        TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    }),
  );
  return child;
}

/** The worker beside API `name` (tools/rehearse/worker.ts); its lines are passed on, prefixed. */
function startJobWorker(name, id) {
  const child = track(
    spawn(process.execPath, ['--import', 'tsx', 'tools/rehearse/worker.ts'], {
      cwd: root,
      env: {
        ...env,
        BUILD_ID: id,
        REHEARSAL_BUILD: name,
        TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );
  createInterface({ input: child.stdout }).on('line', (line) => log(`worker ${name}: ${line}`));
  return child;
}

/** One value of the rehearsal database, as text. */
const sql = (query) => psql(query, { db: DATABASE });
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
      `select json_build_object(${parts.join(', ')})::text from tenant.audit_log where action in (${actions})`,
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
    from tenant.outbox o where o.topic in (${TOPIC_LIST}) and o.created_at >= ${t(since)}
  ), runs as (
    select tenant_id, detail->>'ref' as ref from tenant.audit_log where action = 'rehearsal.probe'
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
  const state = { total: 0, failed: 0, done: null };
  await new Promise((resolve, reject) => {
    child.on('message', (m) => {
      if (m?.type === 'ready') resolve();
      else if (m?.type === 'error') reject(new Error(`load: ${m.message}`));
      else if (m?.type === 'progress') Object.assign(state, { total: m.total, failed: m.failed });
      else if (m?.type === 'done') state.done = m.stats;
    });
    child.once('exit', (code) => reject(new Error(`the load stopped (${code})`)));
  });
  return {
    state,
    async stop() {
      child.send({ type: 'stop' });
      await exited(child);
      if (!state.done) throw new Error('the load sent no totals');
      return state.done;
    },
  };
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

async function rehearse() {
  const ids = { A: buildId({}), B: '' };
  log(`build A has id ${ids.A}`);

  // 1. The database, build A, its API and the proxy.
  await freePorts([PORT, API_PORT.A, API_PORT.B]);
  run(process.execPath, [join(root, 'tools/db/ensure.mjs')]);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  run('pnpm', ['db:migrate', '--target', 'rehearsal']);
  run('pnpm', ['seed', '--target', 'rehearsal', '--storage', '1']);
  const preT03 = makePreT03();
  log(
    `pre-T03 data: ${preT03.versions} history and ${preT03.links} link rows of the seeded records removed`,
  );
  run('pnpm', ['exec', 'tsx', 'tools/rehearse/overrides.ts', '--publish', '--target', 'rehearsal']);
  run('pnpm', ['exec', 'tsx', 'tools/rehearse/online-earlier.ts', '--target', 'rehearsal']);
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
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(INBOX, { recursive: true });

  run(process.execPath, ['tools/rehearse/build.mjs', '--out', join(WORK, 'A')], {
    BUILD_ID: ids.A,
  });
  const apiA = startApi('A', ids.A);
  const workerA = startJobWorker('A', ids.A);
  await apiReady('A');
  await firstBeat('A', ids.A);
  log(`worker A (build ${ids.A}) beats at ${since()}`);
  const proxy = await startProxy();
  await proxy.ask({ type: 'use', build: { name: 'A', dir: join(WORK, 'A'), apiPort: API_PORT.A } });
  log(`build A serves on ${PORT} at ${since()}`);

  // 2. The load.
  const loadSince = dbNow();
  const load = await startLoad();
  log(`load running at ${RATE} requests per second at ${since()}`);

  // 3. The browser session on build A.
  const session = await browserSession();

  // 4. The rehearsal migration, under load.
  const t4 = Date.now();
  run('pnpm', ['db:migrate', '--target', 'rehearsal', '--extra', `tenant=${MIGRATION}`]);
  const migrationMs = Date.now() - t4;
  log(`migration applied in ${migrationMs} ms at ${since()}`);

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

  // 6. The online steps, while the load runs on build B.
  const t6 = Date.now();
  const totalBeforeOnline = load.state.total;
  await runAsync('pnpm', ['db:online', '--target', 'rehearsal']);
  const problems = onlineProblems(readOnlineSteps(DATABASE));
  if (problems.length > 0) {
    throw new Error(`the online steps did not finish every tenant: ${problems.join('; ')}`);
  }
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

  // 8. The load stops after at least MIN_REQUESTS requests.
  await waitFor('the load', async () => load.state.total >= MIN_REQUESTS + RATE, 30 * 60_000);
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
    byBuild: stats.byBuild,
    byOp: stats.byOp,
    beforeSwitch: switchedAt,
    openOnAAtSwitch: openOnA,
    drainMs,
    migrationMs,
    online: {
      ms: onlineMs,
      requests: duringOnline,
      steps: REQUIRED_STEPS,
      rows: onlineRowsAfter,
      preT03,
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
}

function stopAll() {
  for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      stopAll();
      process.exit(1);
    });
  }
  rehearse().then(
    () => process.exit(0),
    (error) => {
      console.error(`rehearse: ${error instanceof Error ? error.stack : error}`);
      stopAll();
      process.exit(1);
    },
  );
}
