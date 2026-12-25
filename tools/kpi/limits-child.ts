// T06CS10: the child processes of `pnpm kpi:limits` (tools/kpi/limits.mjs). Always started as
// `node --import tsx tools/kpi/limits-child.ts <mode> <json>` (never through the `tsx` command,
// whose wrapper process would take a SIGKILL meant for the worker), with the environment of the
// tests (.env.test) pointed at the measurement's own database. Modes:
//
//   queues    creates the queues of the database with the measurement's `QueueOverrides`
//             (`ensureQueues(overrides)`), so a killed run of `bulk` is retried within seconds.
//   worker    runs `startWorker` as `pnpm worker` does (`registerServerJobs()`, the client role,
//             queues `interactive`, `automation`, `bulk`, `pdf` and `webhooks`, dispatching), on
//             the queues made by `queues` (it does not bring them back to the product's
//             settings); prints `ready <pid>` and stops on SIGTERM.
//   kl1       {"mode":"enforce"}: the neighbour load (KL1); prints `KL1_RESULT {json}`.
//   kl2       {"mode":"enforce"}: the even minute (KL2); prints `KL2_RESULT {json}`.
//   kl3       the cost of the limit code (KL3); prints `KL3_RESULT {json}`.
//   kl5       the loads of KL1 and KL2 in `observe` and the `over.*` they counted; `KL5_RESULT`.
//   kl4-start a workspace and its import of 5,000 rows; prints `KL4_STARTED {json}`.
//   kl4-check {"tenantId","host","cookie","importId"}: `importStatus` and the rows written;
//             prints `KL4_CHECK {json}`.
//
// The load runs in this process against the real `createApp` (as `testApp` builds it, without the
// network), so this process is the API process: its memory buckets, its tenant pool of ten
// connections and its cap on database places are the ones measured. The import's rows are written
// by a separate worker process (mode `worker`), as in production.
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { assertSafeDbRole, setTransactionLimitMs } from '../../packages/db/src/index.ts';
import { openQueue, type QueueOverrides } from '../../packages/db/src/queue.ts';
import { takeTenantWorkPlace, tenantWorkInUse } from '../../packages/db/src/tenant-work.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { startWorker, stopOnSignal } from '../../packages/jobs/src/index.ts';
import { testRecordTable } from '../../packages/records/src/testing.ts';
import { registerServerJobs } from '../../packages/server/src/jobs/index.ts';
import { quotaRefusal } from '../../packages/server/src/limits/quota.ts';
import {
  chargeRate,
  memoryRateStore,
  type RateStore,
  type RateSubject,
  setRateHeaders,
} from '../../packages/server/src/limits/rate.ts';
import { portalHostFor, portalRateSubject } from '../../packages/server/src/portal/index.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  seedTenant,
  signInAs,
  type TestApp,
  testApp,
} from '../../packages/server/src/testing.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  type Workspace,
} from '../../packages/server/test/procedures/support.ts';

/** The queue settings of the measurement's database (design 9, KL4; docs/DECISIONS.md). */
export const KPI_QUEUE_OVERRIDES: QueueOverrides = { expireInSeconds: 5, retryDelay: 1 };
/** Rows of each import (KL1, KL4, KL5). */
export const IMPORT_ROWS = 5000;
/** Requests tenant A keeps in flight (KL1, KL5). */
export const A_CONCURRENCY = 64;
/** Samples of B's list alone and, at least, beside A's load (KL1). */
export const B_SAMPLES = 300;
/** The pause between two of B's list requests: a person or a page, not a loop. */
const B_GAP_MS = 20;
/** The longest the loaded phase of KL1 lasts (B samples while A's import runs). */
const LOADED_MAX_MS = 240_000;
/** KL2: requests, their spacing and the user limit. */
export const EVEN_REQUESTS = 1200;
export const EVEN_GAP_MS = 50;
export const EVEN_RATE_USER = 600;
/** KL3: interleaved calls of each arm, and calls of each part timed alone. */
export const COST_CALLS = 2000;
const COST_WARMUP = 200;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const yieldTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
const out = (name: string, value: unknown) => console.log(`${name} ${JSON.stringify(value)}`);
const unique = (prefix: string) =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** The tenant's limits laid over its plan's, before its first request reads them. */
async function setLimits(tenantId: string, limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}

/** A CSV of `n` deals named `<tag> <row number>` (the unique cell), stage `lead`. */
export const dealsCsv = (n: number, tag: string): string =>
  `name,stage\r\n${Array.from({ length: n }, (_, i) => `${tag} ${i},lead\r\n`).join('')}`;

const post = (host: string, procedure: string, cookie: string | null, input?: unknown) =>
  new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
    method: 'POST',
    headers: {
      origin: `https://${host}`,
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(input === undefined ? {} : { json: input }),
  });

interface Answer {
  status: number;
  ms: number;
  retryAfter: string | null;
  code: string | null;
  data: unknown;
}

/** One call through the app; the time is from the request to the last byte of the answer. */
async function call(
  app: Pick<TestApp, 'fetch'>,
  host: string,
  cookie: string | null,
  procedure: string,
  input?: unknown,
): Promise<Answer> {
  const request = post(host, procedure, cookie, input);
  const t0 = performance.now();
  const res = await app.fetch(request);
  const text = await res.text();
  const ms = performance.now() - t0;
  let body: { json?: unknown } = {};
  try {
    body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  } catch {
    body = {};
  }
  const code =
    res.status >= 400 && typeof body.json === 'object' && body.json !== null
      ? String((body.json as { code?: unknown }).code ?? '')
      : null;
  return {
    status: res.status,
    ms,
    retryAfter: res.headers.get('Retry-After'),
    code,
    data: body.json,
  };
}

async function must(answer: Promise<Answer>, what: string): Promise<Answer> {
  const a = await answer;
  if (a.status !== 200) throw new Error(`${what} answered ${a.status} ${JSON.stringify(a.data)}`);
  return a;
}

/** Runs `fn` with the tenant set on an admin connection of the tenant database. */
function onTenant<T>(
  tenantId: string,
  fn: (q: (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    try {
      return await fn((text, params) => c.query(text, params as unknown[]));
    } finally {
      await c.query('rollback');
    }
  });
}

async function importState(tenantId: string, importId: string) {
  return onTenant(tenantId, async (q) => {
    const [row] = await q(
      `select status, next_row from tenant.imports where tenant_id = $1::uuid and id = $2::uuid`,
      [tenantId, importId],
    );
    return { status: String(row?.status ?? 'missing'), nextRow: Number(row?.next_row ?? 0) };
  });
}

/** Members of a workspace, each with a client cookie. */
const membersOf = (ws: Workspace) => [...Object.values(ws.members), ws.mover];

const tally = (answers: { status: number; code: string | null }[]) => {
  const byStatus: Record<string, number> = {};
  for (const a of answers) {
    const key = a.code ? `${a.status} ${a.code}` : String(a.status);
    byStatus[key] = (byStatus[key] ?? 0) + 1;
  }
  return byStatus;
};

// ---------------------------------------------------------------------------------------------
// KL1 (and the first load of KL5): tenant B's list alone, then beside tenant A's 64 requests at
// once and A's import of 5,000 rows.

export async function neighbour(mode: 'enforce' | 'observe') {
  const enforce = mode === 'enforce' ? 1 : 0;
  const [a, b] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  await Promise.all([
    setLimits(a.tenantId, { 'limits.enforce': enforce }),
    setLimits(b.tenantId, { 'limits.enforce': enforce }),
  ]);
  const app = testApp();
  const aAdmin = a.members.admin.session;
  const bAdmin = b.members.admin.session;
  // Both tenants hold 200 deals, so a list of 50 reads a real page.
  for (const [ws, session, tag] of [
    [a, aAdmin, 'kl1a seed'],
    [b, bAdmin, 'kl1b seed'],
  ] as const) {
    await must(
      call(app, ws.host, session.cookie, 'records.importCsv', {
        typeId: DEAL,
        mode: 'create',
        dryRun: false,
        csv: dealsCsv(200, tag),
      }),
      'records.importCsv',
    );
  }
  // B's requests go round its five members, as a team works: no member near `rate.user`.
  const bMembers = membersOf(b);
  let bTurn = 0;
  const bList = () => {
    const m = bMembers[bTurn++ % bMembers.length] as (typeof bMembers)[number];
    return call(app, b.host, m.session.cookie, 'records.list', { typeId: DEAL, limit: 50 });
  };
  for (let i = 0; i < 30; i++) await bList();
  const alone: Answer[] = [];
  for (let i = 0; i < B_SAMPLES; i++) {
    alone.push(await bList());
    await sleep(B_GAP_MS);
  }

  // A's import, then its 64 requests at once (records.list, round its five members).
  const started = await must(
    call(app, a.host, aAdmin.cookie, 'records.importStart', {
      typeId: DEAL,
      mode: 'create',
      csv: dealsCsv(IMPORT_ROWS, 'kl1a'),
    }),
    'records.importStart',
  );
  const importId = (started.data as { importId: string }).importId;
  const runningBy = Date.now() + 60_000;
  for (;;) {
    const s = await importState(a.tenantId, importId);
    if (s.status === 'running' && s.nextRow > 0) break;
    if (s.status !== 'queued' && s.status !== 'running') {
      throw new Error(`A's import ended ${s.status} before the load`);
    }
    if (Date.now() > runningBy) throw new Error("A's import did not start within 60 s");
    await sleep(200);
  }
  const aMembers = membersOf(a);
  const aAnswers: { status: number; code: string | null }[] = [];
  let stop = false;
  let maxPlaces = 0;
  const sampler = setInterval(() => {
    maxPlaces = Math.max(maxPlaces, tenantWorkInUse(a.tenantId));
  }, 2);
  const loops = Array.from({ length: A_CONCURRENCY }, async (_, k) => {
    const m = aMembers[k % aMembers.length] as (typeof aMembers)[number];
    while (!stop) {
      const r = await call(app, a.host, m.session.cookie, 'records.list', {
        typeId: DEAL,
        limit: 50,
      });
      aAnswers.push({ status: r.status, code: r.code });
      // The next request arrives as a network event would, not inside this one's turn.
      await yieldTurn();
    }
  });
  await sleep(1000);
  const loaded: Answer[] = [];
  const loadedStart = Date.now();
  let duringImport = 0;
  let importEnd: { status: string; nextRow: number } = { status: 'running', nextRow: 0 };
  for (;;) {
    loaded.push(await bList());
    importEnd = await importState(a.tenantId, importId);
    if (importEnd.status === 'running' || importEnd.status === 'queued') duringImport += 1;
    else if (loaded.length >= B_SAMPLES) break;
    if (Date.now() - loadedStart > LOADED_MAX_MS && loaded.length >= B_SAMPLES) break;
    await sleep(B_GAP_MS);
  }
  stop = true;
  await Promise.all(loops);
  clearInterval(sampler);
  const importDoneBy = Date.now() + 240_000;
  while (importEnd.status === 'running' || importEnd.status === 'queued') {
    if (Date.now() > importDoneBy) break;
    await sleep(1000);
    importEnd = await importState(a.tenantId, importId);
  }
  return {
    a: a.tenantId,
    b: b.tenantId,
    aloneMs: alone.map((x) => x.ms),
    loadedMs: loaded.map((x) => x.ms),
    bStatuses: tally([...alone, ...loaded]),
    aStatuses: tally(aAnswers),
    aRequests: aAnswers.length,
    loadedSeconds: Math.round((Date.now() - loadedStart) / 100) / 10,
    duringImport,
    importStatus: importEnd.status,
    maxPlaces,
  };
}

// ---------------------------------------------------------------------------------------------
// KL2 (and the second load of KL5): 1,200 requests of one user, one every 50 ms (one minute),
// against `rate.user` 600.

export async function evenMinute(mode: 'enforce' | 'observe') {
  const email = `${unique('kl2')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('kl2'), plan: 'standard', users: [email] });
  await setLimits(tenant.tenantId, {
    'rate.user': EVEN_RATE_USER,
    'limits.enforce': mode === 'enforce' ? 1 : 0,
  });
  const session = await signInAs(email, tenant.host);
  const app = testApp();
  const sent: number[] = [];
  const pending: Promise<Answer>[] = [];
  const t0 = performance.now();
  for (let i = 0; i < EVEN_REQUESTS; i++) {
    const due = t0 + i * EVEN_GAP_MS;
    const wait = due - performance.now();
    if (wait > 0) await sleep(wait);
    sent.push(performance.now() - t0);
    pending.push(call(app, tenant.host, session.cookie, 'me.get'));
  }
  const answers = await Promise.all(pending);
  const gaps = sent.slice(1).map((t, i) => t - (sent[i] as number));
  return {
    tenantId: tenant.tenantId,
    answers: answers.map((a) => ({ status: a.status, retryAfter: a.retryAfter, code: a.code })),
    spanMs: Math.round((sent.at(-1) as number) - (sent[0] as number)),
    maxGapMs: Math.round(Math.max(...gaps)),
  };
}

// ---------------------------------------------------------------------------------------------
// KL3: the time the limit code adds to a request.

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] as number;
};

export async function cost() {
  const email = `${unique('kl3')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('kl3'), plan: 'standard', users: [email] });
  // Limits high enough that every call is admitted: the cost of the code that admits, the case of
  // nearly every request (a refusal ends a request early and costs less).
  const limits = {
    'rate.user': 1_000_000,
    'rate.tenant': 1_000_000,
    'rate.portal': 1_000_000,
    'limits.enforce': 1,
  };
  await setLimits(tenant.tenantId, limits);
  const session = await signInAs(email, tenant.host);
  const passThrough: RateStore = {
    hit: (_key, perMinute) => ({
      ok: true,
      limit: perMinute,
      remaining: perMinute,
      resetSeconds: 0,
    }),
    peek: (_key, perMinute) => ({ limit: perMinute, remaining: perMinute, resetSeconds: 0 }),
  };
  /** The interleaved calls of one procedure on two apps: the limiter's and the pass-through's. */
  const interleaved = async (
    on: Pick<TestApp, 'fetch'>,
    off: Pick<TestApp, 'fetch'>,
    host: string,
    cookie: string,
    procedure: string,
  ) => {
    const onMs: number[] = [];
    const offMs: number[] = [];
    const notOk: Record<string, number> = {};
    for (let i = 0; i < COST_WARMUP + COST_CALLS; i++) {
      const arms = i % 2 === 0 ? ([on, off] as const) : ([off, on] as const);
      for (const arm of arms) {
        const a = await call(arm, host, cookie, procedure);
        if (a.status !== 200) notOk[String(a.status)] = (notOk[String(a.status)] ?? 0) + 1;
        if (i < COST_WARMUP) continue;
        (arm === on ? onMs : offMs).push(a.ms);
      }
    }
    return {
      calls: onMs.length,
      onP95: percentile(onMs, 0.95),
      offP95: percentile(offMs, 0.95),
      onP50: percentile(onMs, 0.5),
      offP50: percentile(offMs, 0.5),
      notOk,
    };
  };
  const member = await interleaved(
    testApp({ rateStore: memoryRateStore() }),
    testApp({ rateStore: passThrough }),
    tenant.host,
    session.cookie,
    'me.get',
  );
  // The parts the pass-through arm still runs, each timed alone with the real functions.
  const time = async (fn: () => Promise<unknown> | unknown): Promise<number[]> => {
    const ms: number[] = [];
    for (let i = 0; i < COST_WARMUP + COST_CALLS; i++) {
      const t0 = performance.now();
      await fn();
      if (i >= COST_WARMUP) ms.push(performance.now() - t0);
    }
    return ms;
  };
  const timeCharge = (host: string, procedure: string, cookie: string, subject: RateSubject) => {
    const requests = Array.from({ length: COST_WARMUP + COST_CALLS }, () =>
      post(host, procedure, cookie),
    );
    let r = 0;
    return time(async () => {
      const raw = requests[r++] as Request;
      await chargeRate(
        { req: { raw } },
        { tenantId: tenant.tenantId, limits, subject, store: passThrough },
      );
      setRateHeaders(raw, new Headers());
    });
  };
  const timePlace = () =>
    time(async () => {
      const place = await takeTenantWorkPlace(tenant.tenantId);
      place.release();
    });
  const chargeMs = await timeCharge(tenant.host, 'me.get', session.cookie, {
    kind: 'user',
    id: session.userId,
  });
  const placeMs = await timePlace();
  const quotaLimits = { ...limits, 'records.count': 1_000_000_000 };
  await quotaRefusal({ tenantId: tenant.tenantId, limits: quotaLimits }, 'records.count', 1);
  const quotaMs = await time(() =>
    quotaRefusal({ tenantId: tenant.tenantId, limits: quotaLimits }, 'records.count', 1),
  );

  // The same for a portal user's `portal.me` on the tenant's portal host (T20CS01). It has
  // no quota, so there is no pre-check to time (`portal.records.create`, the one portal procedure
  // that asks one, runs the function timed above).
  const visitor = `${unique('kl3-portal')}@example.test`;
  await seedPortalUser({ tenantId: tenant.tenantId, email: visitor });
  const portalHost = portalHostFor(tenant.subdomain);
  const portalSession = await portalSignIn(visitor, portalHost);
  const portalCalls = await interleaved(
    portalApp({ rateStore: memoryRateStore() }),
    portalApp({ rateStore: passThrough }),
    portalHost,
    portalSession.cookie,
    'portal.me',
  );
  const portalChargeMs = await timeCharge(
    portalHost,
    'portal.me',
    portalSession.cookie,
    portalRateSubject({ kind: 'user', id: portalSession.portalUserId }),
  );
  const portalPlaceMs = await timePlace();
  return {
    ...member,
    parts: {
      charge: percentile(chargeMs, 0.95),
      place: percentile(placeMs, 0.95),
      quota: percentile(quotaMs, 0.95),
    },
    partCalls: chargeMs.length,
    portal: {
      ...portalCalls,
      parts: {
        charge: percentile(portalChargeMs, 0.95),
        place: percentile(portalPlaceMs, 0.95),
      },
      partCalls: portalChargeMs.length,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// KL5: the loads of KL1 and KL2 in `observe`, and the `over.*` they counted.

async function overOf(tenantIds: string[]): Promise<Record<string, Record<string, number>>> {
  const rows = await withConn('admin', 'platform', (c) =>
    c.query(
      `select tenant_id::text as tenant_id, metric, sum(value)::bigint as value
         from platform.usage_daily
        where tenant_id = any($1::uuid[]) and metric like 'over.%'
        group by 1, 2`,
      [tenantIds],
    ),
  );
  const byTenant: Record<string, Record<string, number>> = {};
  for (const id of tenantIds) byTenant[id] = {};
  for (const row of rows as { tenant_id: string; metric: string; value: string }[]) {
    (byTenant[row.tenant_id] as Record<string, number>)[row.metric] = Number(row.value);
  }
  return byTenant;
}

async function observeLoads() {
  const load1 = await neighbour('observe');
  const load2 = await evenMinute('observe');
  // The usage of a request is written as it ends; give the last writes a moment.
  await sleep(3000);
  const over = await overOf([load1.a, load1.b, load2.tenantId]);
  return {
    neighbour: {
      aStatuses: load1.aStatuses,
      bStatuses: load1.bStatuses,
      aRequests: load1.aRequests,
      maxPlaces: load1.maxPlaces,
      importStatus: load1.importStatus,
      loadedSeconds: load1.loadedSeconds,
    },
    even: { statuses: tally(load2.answers), spanMs: load2.spanMs },
    over: { a: over[load1.a], b: over[load1.b], even: over[load2.tenantId] },
  };
}

// ---------------------------------------------------------------------------------------------
// KL4: the import whose worker is killed (the kills are made by tools/kpi/limits.mjs).

async function kl4Start() {
  const ws = await crmWorkspace();
  await setLimits(ws.tenantId, { 'limits.enforce': 1 });
  const app = testApp();
  const session = ws.members.admin.session;
  const csv = dealsCsv(IMPORT_ROWS, 'kl4');
  const started = await call(app, ws.host, session.cookie, 'records.importStart', {
    typeId: DEAL,
    mode: 'create',
    csv,
  });
  if (started.status !== 200) {
    throw new Error(
      `records.importStart answered ${started.status} ${JSON.stringify(started.data)}`,
    );
  }
  const data = started.data as { importId: string; rows: number };
  return {
    tenantId: ws.tenantId,
    host: ws.host,
    cookie: session.cookie,
    importId: data.importId,
    rows: data.rows,
    startMs: Math.round(started.ms),
    typeId: DEAL,
    nameField: NAME,
    table: testRecordTable(),
  };
}

async function kl4Check(config: {
  tenantId: string;
  host: string;
  cookie: string;
  importId: string;
}) {
  const app = testApp();
  const status = await must(
    call(app, config.host, config.cookie, 'records.importStatus', { importId: config.importId }),
    'records.importStatus',
  );
  const rows = await onTenant(config.tenantId, async (q) => {
    const [row] = await q(
      `with names as (
         select data->>$2 as name from ${testRecordTable()}
          where tenant_id = $3::uuid and type_id = $1::uuid and deleted_at is null
            and data->>$2 like 'kl4 %')
       select count(*)::int as total,
              count(distinct name)::int as distinct_names,
              count(distinct name) filter (
                where name ~ '^kl4 [0-9]+$' and substring(name from 5)::int between 0 and $4::int - 1
              )::int as distinct_rows
         from names`,
      [DEAL, NAME, config.tenantId, IMPORT_ROWS],
    );
    return {
      total: Number(row?.total ?? 0),
      distinctNames: Number(row?.distinct_names ?? 0),
      distinctRows: Number(row?.distinct_rows ?? 0),
    };
  });
  return { status: status.data, ...rows };
}

// ---------------------------------------------------------------------------------------------

async function queues(): Promise<void> {
  const queue = await openQueue({});
  try {
    const ensured = await queue.ensureQueues(KPI_QUEUE_OVERRIDES);
    out(
      'KL_QUEUES',
      ensured.map((q) => ({
        name: q.name,
        expire: q.options.expireInSeconds,
        delay: q.options.retryDelay,
      })),
    );
  } finally {
    await queue.close({ timeoutMs: 1000 });
  }
}

async function worker(): Promise<void> {
  setTransactionLimitMs(30000); // a worker's transaction limit, as `pnpm worker`
  await assertSafeDbRole('client');
  registerServerJobs();
  const handle = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'],
    dispatch: true,
    build: null,
    // The queues exist already, with the measurement's settings (mode `queues`): a worker that
    // names the schema leaves them as they are.
    schema: 'pgboss',
  });
  stopOnSignal(handle);
  console.log(`ready ${process.pid}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2] ?? 'worker';
  const config = JSON.parse(process.argv[3] ?? '{}');
  if (mode === 'worker') {
    await worker();
  } else {
    try {
      // Each request's `limit.over` line is the product's log, not this tool's output.
      const log = console.log.bind(console);
      console.log = (...args: unknown[]) => {
        if (typeof args[0] === 'string' && args[0].startsWith('{"msg":"limit.over"')) return;
        log(...args);
      };
      if (mode === 'queues') await queues();
      else if (mode === 'kl1') out('KL1_RESULT', await neighbour(config.mode ?? 'enforce'));
      else if (mode === 'kl2') out('KL2_RESULT', await evenMinute(config.mode ?? 'enforce'));
      else if (mode === 'kl3') out('KL3_RESULT', await cost());
      else if (mode === 'kl5') out('KL5_RESULT', await observeLoads());
      else if (mode === 'kl4-start') out('KL4_STARTED', await kl4Start());
      else if (mode === 'kl4-check') out('KL4_CHECK', await kl4Check(config));
      else throw new Error(`unknown mode "${mode}"`);
      process.exit(0);
    } catch (error) {
      console.error(`limits-child ${mode}: ${error instanceof Error ? error.stack : error}`);
      process.exit(1);
    }
  }
}
