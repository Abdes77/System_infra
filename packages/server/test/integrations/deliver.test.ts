// KINT1, delivery (TINTS09; autobuild/SPEC.md Q37.75; docs/design/part-37.md section 3): every
// planned journal row becomes one push of the record's newest values and ends `sent`, `skipped` or
// `failed`; passing failures are tried again for up to 24 hours; no row stays `pending`; no vendor
// object is made twice for one record and rule.
//
// Two tenants, each with three rules on the deal type, one per fake vendor of TINTS05 to TINTS07
// (`fake-vendors.ts`: HubSpot contacts, HighLevel contacts, Housecall Pro customers). The measured
// run: record events (creates, then rounds of updates of the same records, every other round
// changing only a field no rule maps), the jobs run by the job harness (`runJobsUntilIdle`), some
// events planned twice and some rows announced twice. Measured: each event planned once (one row
// per rule), each row pushed once (the fakes' request log by idempotency key and the tenant's
// `connector_calls` of source `integrations` agree), and 0 duplicate vendor objects (one object
// per record and rule). Then the rules, each on records of their own written while planning is
// off (the reader of the tenant's state answers without `integrations.core`) and rows written
// here, worked by `deliverOnce` with a later clock: a forced 429 and 503 tried again and then
// sent, a lasting 422 `failed` `http_422`, a failure past 24 hours `failed`, an unchanged record
// `skipped`, a run that throws on the last attempt `failed` `internal`, a run cut off after its
// claim picked up again by the sweep and sent once, a row blocked behind a stuck row answering
// `again` at the blocker's time, a row older than 24 hours `expired`, the call quota, a row of
// event `test` recorded with call source `test`, and a 429 through the job harness leaving a
// delayed continuation that sends the row after the delay.
//
// `pnpm test` (and so `pnpm verify`) runs a short form (2 tenants × 3 records × 3 events) that
// proves the rules and prints the readings; with `INTEGRATIONS_KPI=1` it runs 500 record events
// (2 tenants × 50 records × 5 events). The counts are checked in both forms.
import { performance } from 'node:perf_hooks';
import type { ConfigObject } from '@erp/config';
import { type Actor, commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, type RanJob, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  CLAIM_SECONDS,
  DELIVERY_WINDOW_MS,
  type DeliverOptions,
  deliverOnce,
  RETRY_DELAYS_MS,
  retryDelayMs,
} from '../../src/integrations/deliver.ts';
import {
  INTEGRATIONS_DELIVER_JOB,
  INTEGRATIONS_PLAN_JOB,
  INTEGRATIONS_SWEEP_JOB,
  integrationJobHooks,
} from '../../src/integrations/jobs.ts';
import { PLANNED_TOPIC, planRecordEvent } from '../../src/integrations/plan.ts';
import {
  LOCK_GRACE_SECONDS,
  SWEEP_BATCH,
  SWEEP_QUIET_SECONDS,
  sweepIntegrations,
} from '../../src/integrations/sweep.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import {
  addConnection,
  type Body,
  type FakeVendors,
  GOHIGHLEVEL_FAKE_HOST,
  GOHIGHLEVEL_FAKE_LOCATION,
  HOUSECALL_PRO_FAKE_HOST,
  HUBSPOT_FAKE_HOST,
  HUBSPOT_FAKE_PORTAL,
  startFakeVendors,
} from './fake-vendors.ts';

const FULL = process.env.INTEGRATIONS_KPI === '1';
/** Records per tenant of the measured run. */
const RECORDS = FULL ? 50 : 3;
/** Update rounds of the measured run: odd rounds change the name, even ones only the stage. */
const ROUNDS = FULL ? 4 : 2;
const TENANTS = 2;
/** Record events written (to each tenant in turn) before the job harness runs. */
const BATCH = 10;
/** Stages a stage-only round sets (a field no rule maps). */
const STAGES = ['qualified', 'proposal', 'negotiation', 'won'];
/** The record events of the measured run. */
const EVENTS = TENANTS * RECORDS * (1 + ROUNDS);

const SYNC_ROLE = '0190f300-0000-7000-8000-00000000f911';
const FEATURES = [
  'core',
  'integrations.core',
  'integrations.hubspot',
  'integrations.gohighlevel',
  'integrations.housecall_pro',
];

const syncRole = {
  id: SYNC_ROLE,
  kind: 'role',
  key: 'x_sync_deliver',
  rev: 1,
  body: {
    name: { en: 'Sync deliverer' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true } } },
  },
} as ConfigObject;

type Vendor = 'hubspot' | 'gohighlevel' | 'housecall_pro';
const VENDORS: Vendor[] = ['hubspot', 'gohighlevel', 'housecall_pro'];

/** Where each vendor keeps the pushed objects, and the name field the rules map to. */
const VENDOR_OF: Record<Vendor, { host: string; kind: string; nameOf: (o: Body) => unknown }> = {
  hubspot: {
    host: HUBSPOT_FAKE_HOST,
    kind: 'contacts',
    nameOf: (o) => (o.properties as Body | undefined)?.firstname,
  },
  gohighlevel: { host: GOHIGHLEVEL_FAKE_HOST, kind: 'contacts', nameOf: (o) => o.firstName },
  housecall_pro: { host: HOUSECALL_PRO_FAKE_HOST, kind: 'customers', nameOf: (o) => o.first_name },
};

interface Tenant {
  ws: Workspace;
  mark: string;
  connections: Record<Vendor, string>;
  rules: Record<Vendor, string>;
  actor: Actor;
}

interface Row {
  id: string;
  version: number;
}

const app = testApp();
let fakes: FakeVendors;
const tenants: Tenant[] = [];
/** While false, the reader of the tenant's state answers without `integrations.core`. */
let planning = true;

const asMigrator = <T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

const setFeatures = (tenantId: string, features: Record<string, boolean>) =>
  withConn('migrator', 'platform', async (c) => {
    for (const key of Object.keys(features)) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify(features)],
    );
  });

const MAPPING: Record<Vendor, string> = {
  hubspot: 'firstname',
  gohighlevel: 'firstName',
  housecall_pro: 'first_name',
};
const OBJECT: Record<Vendor, string> = {
  hubspot: 'contacts',
  gohighlevel: 'contacts',
  housecall_pro: 'customers',
};

async function addRule(t: Pick<Tenant, 'ws' | 'actor'>, connectionId: string, vendor: Vendor) {
  const id = newId();
  await commitChange(t.ws.db, {
    actor: t.actor,
    action: 'integrationstest.rule',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      tx.query(
        `insert into tenant.integration_sync_rules
           (tenant_id, id, name, connection_id, object, type_id, events, role_id, mapping)
         values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6::uuid, array['created', 'updated'],
                 $7::uuid, $8::jsonb)`,
        [
          tx.tenantId,
          id,
          `KINT1 ${vendor}`,
          connectionId,
          OBJECT[vendor],
          DEAL,
          SYNC_ROLE,
          JSON.stringify([{ source: NAME, target: MAPPING[vendor] }]),
        ],
      ),
    audit: () => ({}),
    events: () => [{ topic: 'integrationstest.noise', payload: {} }],
  });
  return id;
}

async function newTenant(n: number): Promise<Tenant> {
  const ws = await crmWorkspace('standard', [syncRole]);
  await setFeatures(ws.tenantId, Object.fromEntries(FEATURES.map((f) => [f, true])));
  const actor: Actor = { userId: null, staffId: null, requestId: `kint1-${n}` };
  const connections: Record<Vendor, string> = {
    hubspot: await addConnection(ws.db, actor, {
      connector: 'hubspot',
      settings: { portalId: String(HUBSPOT_FAKE_PORTAL) },
      secrets: { token: `tok-kint1-${n}` },
    }),
    gohighlevel: await addConnection(ws.db, actor, {
      connector: 'gohighlevel',
      settings: { locationId: GOHIGHLEVEL_FAKE_LOCATION },
      secrets: { token: `tok-kint1-${n}` },
    }),
    housecall_pro: await addConnection(ws.db, actor, {
      connector: 'housecall_pro',
      secrets: { apiKey: `key-kint1-${n}` },
    }),
  };
  const base = { ws, actor };
  const rules: Record<Vendor, string> = {
    hubspot: await addRule(base, connections.hubspot, 'hubspot'),
    gohighlevel: await addRule(base, connections.gohighlevel, 'gohighlevel'),
    housecall_pro: await addRule(base, connections.housecall_pro, 'housecall_pro'),
  };
  return { ws, mark: `KINT1-${n}-${newId().slice(-6)}`, connections, rules, actor };
}

const call = <T>(t: Tenant, procedure: string, input: Json) =>
  answer<T>(app.as(t.ws.members.admin.session, t.ws.host).call(procedure, input));

async function createRecord(t: Tenant, name: string): Promise<Row> {
  const res = await call<Row>(t, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead' },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

async function updateRecord(t: Tenant, row: Row, values: Record<string, Json>): Promise<Row> {
  const res = await call<Row>(t, 'records.update', {
    typeId: DEAL,
    id: row.id,
    expectedVersion: row.version,
    values,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

const tenantIds = () => tenants.map((t) => t.ws.tenantId);
const runAll = () => runJobsUntilIdle({ tenantIds: tenantIds(), maxPasses: 5_000 });

/** Writes records with planning off: their events plan nothing. */
async function unplanned<T>(fn: () => Promise<T>): Promise<T> {
  planning = false;
  try {
    const out = await fn();
    await runAll();
    return out;
  } finally {
    planning = true;
  }
}

interface JournalRow {
  id: string;
  rule_id: string;
  record_id: string;
  event: string;
  idempotency_key: string;
  state: string;
  attempts: number;
  external_id: string | null;
  error_code: string | null;
  created_at: Date;
  locked_until: Date | null;
}

const journal = (t: Tenant, where = 'true', params: unknown[] = []) =>
  asMigrator<JournalRow>(
    t.ws.tenantId,
    `select id::text, rule_id::text, record_id::text, event, idempotency_key, state, attempts,
            external_id, error_code, created_at, locked_until
       from tenant.integration_events where ${where} order by created_at, id`,
    params,
  );

const rowOf = async (t: Tenant, id: string): Promise<JournalRow> => {
  const [row] = await journal(t, 'id = $1::uuid', [id]);
  if (!row) throw new Error(`no journal row ${id}`);
  return row;
};

/** A pending row written here (not by the planner); `announce`: with its planned event. */
async function pendingRow(
  t: Tenant,
  vendor: Vendor,
  recordId: string,
  options: { event?: 'updated' | 'test'; announce?: boolean } = {},
): Promise<string> {
  const id = newId();
  await commitChange(t.ws.db, {
    actor: t.actor,
    action: 'integrationstest.row',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      tx.query(
        `insert into tenant.integration_events
           (tenant_id, id, rule_id, record_id, type_id, event, idempotency_key, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, 'pending')`,
        [tx.tenantId, id, t.rules[vendor], recordId, DEAL, options.event ?? 'updated', `t:${id}`],
      ),
    audit: () => ({}),
    events: () => [
      options.announce
        ? { topic: PLANNED_TOPIC, payload: { id } }
        : { topic: 'integrationstest.noise', payload: {} },
    ],
  });
  return id;
}

const later = (ms: number) => new Date(Date.now() + ms);

const deliver = (t: Tenant, id: string, options: Partial<DeliverOptions> = {}) =>
  deliverOnce(t.ws.db, t.actor, id, { features: FEATURES, limits: {}, ...options });

/** The fakes' requests made for journal row `id` (its idempotency key). */
const requestsOf = (id: string) =>
  fakes.server.requests.filter((r) => r.headers['idempotency-key'] === `integrations:${id}`);

const callsOf = (t: Tenant, source: string) =>
  asMigrator<{ n: number }>(
    t.ws.tenantId,
    'select count(*)::int as n from tenant.connector_calls where source = $1',
    [source],
  ).then(([r]) => r?.n ?? 0);

const monthCalls = (t: Tenant) =>
  asMigrator<{ n: number }>(
    t.ws.tenantId,
    `select coalesce(sum(calls), 0)::int as n from tenant.workflow_usage
      where day >= date_trunc('month', (now() at time zone 'utc'))::date`,
  ).then(([r]) => r?.n ?? 0);

/** Works every pending row of the tenants with a clock that moves on, until none is left. */
async function drain(): Promise<number> {
  let worked = 0;
  for (let pass = 1; pass <= 20; pass++) {
    let left = 0;
    for (const t of tenants) {
      for (const row of await journal(t, `state = 'pending'`)) {
        left++;
        worked++;
        await deliver(t, row.id, { now: later(pass * 6 * 60_000) });
      }
    }
    if (left === 0) return worked;
  }
  throw new Error('drain: rows still pending after 20 passes');
}

/** A job context for a direct call of a job function (as plan.test.ts writes it). */
const ctxOf = (t: Tenant, job: string): JobContext =>
  ({
    job,
    tenantId: t.ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${job}:${newId()}`,
    commit: (change) => commitChange(t.ws.db, change),
  }) as JobContext;

/** Makes the delayed jobs of `job` for `tenantId` in the harness's scratch queues ready now. */
async function releaseDelayed(tenantId: string, job: string): Promise<number> {
  return withConn('migrator', 'tenant', async (c) => {
    const schemas = (await c.query(
      `select schemaname from pg_tables where tablename = 'job' and schemaname like 'pgboss_t_%'`,
    )) as { schemaname: string }[];
    let moved = 0;
    for (const { schemaname } of schemas) {
      const rows = (await c.query(
        `update ${schemaname}.job set start_after = now()
          where state = 'created' and start_after > now()
            and data->>'job' = $1 and data->>'tenantId' = $2
          returning id`,
        [job, tenantId],
      )) as unknown[];
      moved += rows.length;
    }
    return moved;
  });
}

beforeAll(async () => {
  registerServerJobs();
  fakes = await startFakeVendors();
  for (let n = 1; n <= TENANTS; n++) tenants.push(await newTenant(n));
  // A reader of the tenant's state of this file's own, read after the features were set.
  const real = runtimeReader();
  integrationJobHooks.runtime = {
    async get(tenantId) {
      const state = await real.get(tenantId);
      if (!state || planning) return state;
      return { ...state, features: state.features.filter((f) => f !== 'integrations.core') };
    },
  };
  // Whatever the seeding left to run.
  await runAll();
}, 240_000);

afterAll(async () => {
  integrationJobHooks.runtime = null;
  integrationJobHooks.now = null;
  await closeJobsHarness();
  await fakes?.close();
});

describe('KINT1: the measured run', () => {
  it(`${EVENTS} record events: each planned once, each row pushed once, 0 duplicate vendor objects`, async () => {
    const started = performance.now();
    const requestsBefore = fakes.server.requests.length;
    const callsBefore = (await Promise.all(tenants.map((t) => callsOf(t, 'integrations')))).reduce(
      (a, b) => a + b,
      0,
    );
    const records = new Map<Tenant, Row[]>(tenants.map((t) => [t, []]));
    let events = 0;
    const ran: RanJob[] = [];
    for (let round = 0; round <= ROUNDS; round++) {
      for (let from = 0; from < RECORDS; from += BATCH) {
        for (const t of tenants) {
          const rows = records.get(t) ?? [];
          for (let i = from; i < Math.min(from + BATCH, RECORDS); i++) {
            if (round === 0) {
              rows.push(await createRecord(t, `${t.mark}-r${i}-v0`));
            } else {
              const values: Record<string, Json> =
                round % 2 === 1
                  ? { [NAME]: `${t.mark}-r${i}-v${round}` }
                  : { [STAGE]: STAGES[round % STAGES.length] as string };
              rows[i] = await updateRecord(t, rows[i] as Row, values);
            }
            events++;
          }
        }
        ran.push(...(await runAll()));
      }
    }
    expect(events).toBe(EVENTS);

    // Some events delivered twice: the planner plans nothing again.
    for (const t of tenants) {
      const [first] = await journal(t, `event = 'created'`);
      if (!first) throw new Error('no planned row');
      const eventId = first.idempotency_key.split(':')[0] as string;
      const again = await planRecordEvent(
        ctxOf(t, INTEGRATIONS_PLAN_JOB),
        { eventId, event: 'created', typeId: DEAL, recordId: first.record_id },
        FEATURES,
      );
      expect(again).toEqual([]);
    }
    // Some rows announced twice: the deliverer pushes nothing again.
    const sentSoFar = fakes.server.requests.length;
    for (const t of tenants) {
      const sent = (await journal(t, `state = 'sent'`)).slice(0, 3);
      await commitChange(t.ws.db, {
        actor: t.actor,
        action: 'integrationstest.announce',
        object: { kind: 'test', id: t.ws.tenantId },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => {},
        audit: () => ({}),
        events: () => sent.map((r) => ({ topic: PLANNED_TOPIC, payload: { id: r.id } })),
      });
    }
    ran.push(...(await runAll()));
    expect(fakes.server.requests.length).toBe(sentSoFar);
    // Rows that waited behind an older one of their record and rule, worked with a later clock.
    const drained = await drain();

    const seconds = (performance.now() - started) / 1000;
    let planned = 0;
    let sent = 0;
    let unchanged = 0;
    let other = 0;
    let duplicates = 0;
    for (const t of tenants) {
      const rows = (await journal(t)).filter((r) => r.event !== 'test');
      planned += rows.length;
      // Each event planned once: one row per rule, the keys unique.
      const keys = new Set(rows.map((r) => r.idempotency_key));
      expect(keys.size).toBe(rows.length);
      const eventIds = new Set(rows.map((r) => r.idempotency_key.split(':')[0]));
      expect(eventIds.size).toBe(RECORDS * (1 + ROUNDS));
      expect(rows.length).toBe(RECORDS * (1 + ROUNDS) * VENDORS.length);
      for (const row of rows) {
        if (row.state === 'sent') {
          sent++;
          // Each row pushed once: one request with its key (no failure was forced here).
          expect(requestsOf(row.id)).toHaveLength(1);
        } else if (row.state === 'skipped' && row.error_code === 'unchanged') {
          unchanged++;
          expect(requestsOf(row.id)).toHaveLength(0);
        } else {
          other++;
        }
      }
      // One vendor object per record and rule: every sent row of a pair names the same id.
      const byPair = new Map<string, Set<string>>();
      for (const row of rows.filter((r) => r.state === 'sent')) {
        const pair = `${row.rule_id}:${row.record_id}`;
        const ids = byPair.get(pair) ?? new Set<string>();
        ids.add(row.external_id ?? '');
        byPair.set(pair, ids);
      }
      expect(byPair.size).toBe(RECORDS * VENDORS.length);
      for (const ids of byPair.values()) duplicates += ids.size - 1;
      for (const vendor of VENDORS) {
        const { host, kind, nameOf } = VENDOR_OF[vendor];
        const mine = [...fakes.objects(host, kind).values()].filter((o) =>
          String(nameOf(o) ?? '').startsWith(`${t.mark}-r`),
        );
        const perRecord = new Map<string, number>();
        for (const o of mine) {
          const record = String(nameOf(o)).replace(/-v\d+$/, '');
          perRecord.set(record, (perRecord.get(record) ?? 0) + 1);
        }
        expect(perRecord.size).toBe(RECORDS);
        for (const n of perRecord.values()) duplicates += n - 1;
      }
    }
    const requests = fakes.server.requests.length - requestsBefore;
    const calls =
      (await Promise.all(tenants.map((t) => callsOf(t, 'integrations')))).reduce(
        (a, b) => a + b,
        0,
      ) - callsBefore;
    const deliverRuns = ran.filter((r) => r.job === INTEGRATIONS_DELIVER_JOB);
    console.log(
      `KINT1 ${FULL ? 'full' : 'short'} run: ${events} record events, ${planned} rows planned, ` +
        `${sent} sent, ${unchanged} skipped unchanged, ${other} other, ${drained} worked late, ` +
        `${deliverRuns.length} deliver runs, ${requests} vendor requests, ${calls} connector_calls ` +
        `(integrations), ${duplicates} duplicate vendor objects, ${seconds.toFixed(1)} s`,
    );
    expect(other).toBe(0);
    expect(sent + unchanged).toBe(planned);
    // Each name round pushes; each stage-only round is unchanged.
    const nameRounds = Math.ceil(ROUNDS / 2);
    expect(sent).toBe(TENANTS * RECORDS * VENDORS.length * (1 + nameRounds));
    // The request log and connector_calls agree, one request per sent row.
    expect(requests).toBe(sent);
    expect(calls).toBe(requests);
    expect(duplicates).toBe(0);
    expect(deliverRuns.every((r) => r.outcome === 'done' || r.outcome === 'again')).toBe(true);
    expect((await Promise.all(tenants.map((t) => journal(t, `state = 'pending'`)))).flat()).toEqual(
      [],
    );
  }, 900_000);
});

describe('KINT1: the rules of an attempt', () => {
  let t: Tenant;
  let n = 0;
  /** A record of its own, written while planning is off. */
  const scenarioRecord = (name = 'case') =>
    unplanned(() => createRecord(t, `${t.mark}-${name}-${++n}`));

  beforeAll(() => {
    t = tenants[0] as Tenant;
  }, 60_000);

  it('retryDelayMs: 1, 5, 15, 60, 240 minutes, then 240 again; at least the vendor’s retry-after', () => {
    expect([1, 2, 3, 4, 5, 6, 9].map((a) => retryDelayMs(a, null) / 60_000)).toEqual([
      1, 5, 15, 60, 240, 240, 240,
    ]);
    expect(retryDelayMs(1, 300)).toBe(300_000);
    expect(retryDelayMs(3, 10)).toBe(RETRY_DELAYS_MS[2]);
  }, 60_000);

  it('a forced 429 and a forced 503 are tried again and then sent', async () => {
    const record = await scenarioRecord('retry');
    const hub = await pendingRow(t, 'hubspot', record.id);
    fakes.failNext(HUBSPOT_FAKE_HOST, /^\/crm\/v3\/objects\/contacts$/, {
      status: 429,
      retryAfter: 120,
    });
    expect(await deliver(t, hub, { now: later(0) })).toEqual({ again: 120 });
    expect(await rowOf(t, hub)).toMatchObject({
      state: 'pending',
      attempts: 1,
      error_code: 'http_429',
    });
    // Not yet due: no call.
    expect((await deliver(t, hub, { now: later(30_000) })).again).toBeGreaterThan(0);
    expect(requestsOf(hub)).toHaveLength(1);
    expect(await deliver(t, hub, { now: later(125_000) })).toEqual({});
    expect(await rowOf(t, hub)).toMatchObject({ state: 'sent', attempts: 1 });
    expect(requestsOf(hub)).toHaveLength(2);

    const ghl = await pendingRow(t, 'gohighlevel', record.id);
    fakes.failNext(GOHIGHLEVEL_FAKE_HOST, /^\/contacts\/$/, { status: 503 }, 'POST');
    expect(await deliver(t, ghl, { now: later(0) })).toEqual({ again: 60 });
    expect(await rowOf(t, ghl)).toMatchObject({ state: 'pending', error_code: 'http_503' });
    fakes.failNext(GOHIGHLEVEL_FAKE_HOST, /^\/contacts\/$/, { status: 503 }, 'POST');
    expect(await deliver(t, ghl, { now: later(61_000) })).toEqual({ again: 300 });
    expect(await deliver(t, ghl, { now: later(61_000 + 301_000) })).toEqual({});
    expect(await rowOf(t, ghl)).toMatchObject({ state: 'sent', attempts: 2 });
    expect(requestsOf(ghl)).toHaveLength(3);
  }, 60_000);

  it('a lasting 422 ends `failed`, `http_422`', async () => {
    const record = await scenarioRecord('lasting');
    const row = await pendingRow(t, 'housecall_pro', record.id);
    fakes.failNext(HOUSECALL_PRO_FAKE_HOST, /^\/customers$/, { status: 422 }, 'POST');
    expect(await deliver(t, row)).toEqual({});
    expect(await rowOf(t, row)).toMatchObject({ state: 'failed', error_code: 'http_422' });
    expect(requestsOf(row)).toHaveLength(1);
  }, 60_000);

  it('a passing failure whose next try falls past 24 hours ends `failed` with its code', async () => {
    const record = await scenarioRecord('late');
    const row = await pendingRow(t, 'hubspot', record.id);
    const created = (await rowOf(t, row)).created_at.getTime();
    fakes.failNext(HUBSPOT_FAKE_HOST, /^\/crm\/v3\/objects\/contacts$/, { status: 503 });
    expect(await deliver(t, row, { now: new Date(created + DELIVERY_WINDOW_MS - 30_000) })).toEqual(
      {},
    );
    expect(await rowOf(t, row)).toMatchObject({
      state: 'failed',
      error_code: 'http_503',
      attempts: 1,
    });
  }, 60_000);

  it('a row planned more than 24 hours ago and never sent ends `expired` without a call', async () => {
    const record = await scenarioRecord('expired');
    const row = await pendingRow(t, 'gohighlevel', record.id);
    const created = (await rowOf(t, row)).created_at.getTime();
    expect(await deliver(t, row, { now: new Date(created + DELIVERY_WINDOW_MS + 1_000) })).toEqual(
      {},
    );
    expect(await rowOf(t, row)).toMatchObject({ state: 'failed', error_code: 'expired' });
    expect(requestsOf(row)).toHaveLength(0);
  }, 60_000);

  it('an unchanged record is `skipped` and uses no quota; at the limit the row ends `limit_calls`', async () => {
    const record = await scenarioRecord('quota');
    const first = await pendingRow(t, 'hubspot', record.id);
    const before = await monthCalls(t);
    expect(await deliver(t, first)).toEqual({});
    expect(await rowOf(t, first)).toMatchObject({ state: 'sent' });
    expect(await monthCalls(t)).toBe(before + 1);

    const same = await pendingRow(t, 'hubspot', record.id);
    expect(await deliver(t, same)).toEqual({});
    expect(await rowOf(t, same)).toMatchObject({ state: 'skipped', error_code: 'unchanged' });
    expect(requestsOf(same)).toHaveLength(0);
    expect(await monthCalls(t)).toBe(before + 1);

    await unplanned(() => updateRecord(t, record, { [NAME]: `${t.mark}-quota-changed` }));
    const over = await pendingRow(t, 'hubspot', record.id);
    const used = await monthCalls(t);
    expect(await deliver(t, over, { limits: { 'workflows.callsPerMonth': used } })).toEqual({});
    expect(await rowOf(t, over)).toMatchObject({ state: 'failed', error_code: 'limit_calls' });
    expect(requestsOf(over)).toHaveLength(0);
    expect(await monthCalls(t)).toBe(used);
  }, 60_000);

  it('a row of event `test` is pushed with call source `test`', async () => {
    const record = await scenarioRecord('test');
    const row = await pendingRow(t, 'hubspot', record.id, { event: 'test' });
    const tests = await callsOf(t, 'test');
    const pushes = await callsOf(t, 'integrations');
    expect(await deliver(t, row)).toEqual({});
    expect(await rowOf(t, row)).toMatchObject({ state: 'sent' });
    expect(await callsOf(t, 'test')).toBe(tests + 1);
    expect(await callsOf(t, 'integrations')).toBe(pushes);
    // The row of `test` gives the next push of the record its vendor id: an update, no create.
    await unplanned(() => updateRecord(t, record, { [NAME]: `${t.mark}-test-changed` }));
    const next = await pendingRow(t, 'hubspot', record.id);
    expect(await deliver(t, next)).toEqual({});
    const [a, b] = [await rowOf(t, row), await rowOf(t, next)];
    expect(b.external_id).toBe(a.external_id);
    expect(requestsOf(next).map((r) => r.method)).toEqual(['PATCH']);
  }, 60_000);

  it('a run that throws on the last attempt ends the row `failed`, `internal`', async () => {
    const record = await scenarioRecord('throws');
    const row = await pendingRow(t, 'housecall_pro', record.id);
    await expect(deliver(t, row, { limits: throwingLimits(), lastAttempt: true })).rejects.toThrow(
      'kint1 fault',
    );
    expect(await rowOf(t, row)).toMatchObject({ state: 'failed', error_code: 'internal' });
    expect(requestsOf(row)).toHaveLength(0);
  }, 60_000);

  it('a run cut off after its claim blocks the next row of its record and rule, and the sweep picks it up and sends it once', async () => {
    const record = await scenarioRecord('stuck');
    const stuck = await pendingRow(t, 'gohighlevel', record.id);
    const start = Date.now();
    await expect(
      deliver(t, stuck, { now: new Date(start), limits: throwingLimits() }),
    ).rejects.toThrow('kint1 fault');
    const claimed = await rowOf(t, stuck);
    expect(claimed.state).toBe('pending');
    expect(claimed.locked_until?.getTime()).toBe(start + CLAIM_SECONDS * 1000);
    expect(requestsOf(stuck)).toHaveLength(0);

    // A newer row of the same record and rule waits for the blocker's claim to run out.
    const blocked = await pendingRow(t, 'gohighlevel', record.id);
    expect(await deliver(t, blocked, { now: new Date(start + 10_000) })).toEqual({
      again: CLAIM_SECONDS - 10,
    });
    // After its claim ran out, it waits for the older row (at least 5 s).
    expect(await deliver(t, blocked, { now: new Date(start + 200_000) })).toEqual({ again: 5 });

    // The sweep, through its job, after the claim ran out (and nothing wrote either row for
    // `SWEEP_QUIET_SECONDS`): both rows planned again and sent.
    const at =
      start + (Math.max(CLAIM_SECONDS + LOCK_GRACE_SECONDS, SWEEP_QUIET_SECONDS) + 1) * 1000;
    integrationJobHooks.now = () => new Date(at);
    try {
      await commitChange(t.ws.db, {
        actor: t.actor,
        action: 'integrationstest.sweep',
        object: { kind: 'test', id: t.ws.tenantId },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => {},
        audit: () => ({}),
        events: () => [{ topic: `job.${INTEGRATIONS_SWEEP_JOB}`, payload: {} }],
      });
      const ran = await runAll();
      expect(ran.filter((r) => r.job === INTEGRATIONS_SWEEP_JOB).map((r) => r.outcome)).toEqual([
        'done',
      ]);
    } finally {
      integrationJobHooks.now = null;
    }
    expect(await rowOf(t, stuck)).toMatchObject({ state: 'sent' });
    expect(requestsOf(stuck)).toHaveLength(1);
    // The newer row, behind it, ends too: the same values, so `unchanged`.
    await drain();
    expect(await rowOf(t, blocked)).toMatchObject({ state: 'skipped', error_code: 'unchanged' });
    expect(requestsOf(blocked)).toHaveLength(0);
  }, 60_000);

  it('a 429 through the job harness leaves a delayed continuation that sends the row after the delay', async () => {
    const record = await scenarioRecord('queued');
    fakes.failNext(HOUSECALL_PRO_FAKE_HOST, /^\/customers$/, { status: 429 }, 'POST');
    const row = await pendingRow(t, 'housecall_pro', record.id, { announce: true });
    const [event] = await asMigrator<{ id: string }>(
      t.ws.tenantId,
      `select id::text from tenant.outbox where topic = $1 and payload->>'id' = $2`,
      [PLANNED_TOPIC, row],
    );
    const ofRow = (ran: RanJob[]) =>
      ran.filter((r) => r.job === INTEGRATIONS_DELIVER_JOB && r.ref === event?.id);
    expect(ofRow(await runAll()).map((r) => r.outcome)).toEqual(['again']);
    expect(await rowOf(t, row)).toMatchObject({
      state: 'pending',
      attempts: 1,
      error_code: 'http_429',
    });
    // The continuation waits in the queue; nothing runs it before its time.
    expect(ofRow(await runAll())).toEqual([]);
    // A minute later (the queue's delay and the row's clock both moved on).
    integrationJobHooks.now = () => later(61_000);
    try {
      expect(await releaseDelayed(t.ws.tenantId, INTEGRATIONS_DELIVER_JOB)).toBeGreaterThanOrEqual(
        1,
      );
      expect(ofRow(await runAll()).map((r) => r.outcome)).toEqual(['done']);
    } finally {
      integrationJobHooks.now = null;
    }
    expect(await rowOf(t, row)).toMatchObject({ state: 'sent', attempts: 1 });
    expect(requestsOf(row)).toHaveLength(2);
  }, 60_000);

  it('the sweep moves on through a backlog of more than one batch and then stops', async () => {
    // More due rows than one run plans, quiet and older than every other row of the tenant, of a
    // record and rule (rows waiting behind each other look like this: their wait writes nothing).
    const mine = Array.from({ length: SWEEP_BATCH + 5 }, () => newId());
    const recordId = newId();
    const ago = new Date(Date.now() - 10 * 60_000);
    await commitChange(t.ws.db, {
      actor: t.actor,
      action: 'integrationstest.rows',
      object: { kind: 'test', id: recordId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        tx.query(
          `insert into tenant.integration_events
             (tenant_id, id, rule_id, record_id, type_id, event, idempotency_key, state,
              next_attempt_at, created_at, updated_at)
           select $1::uuid, id, $2::uuid, $3::uuid, $4::uuid, 'updated', 't:' || id::text,
                  'pending', $5::timestamptz, $5::timestamptz, $5::timestamptz
             from unnest($6::uuid[]) as id`,
          [tx.tenantId, t.rules.hubspot, recordId, DEAL, ago, mine],
        ),
      audit: () => ({}),
      events: () => [{ topic: 'integrationstest.noise', payload: {} }],
    });
    const planned: string[][] = [];
    const sweep = async () => {
      const ctx = ctxOf(t, INTEGRATIONS_SWEEP_JOB);
      const result = await sweepIntegrations(
        {
          ...ctx,
          commit: async (change) => {
            const found = await ctx.commit(change);
            planned.push((found as { ids: string[] }).ids.filter((id) => mine.includes(id)));
            return found;
          },
        } as JobContext,
        new Date(),
      );
      return result;
    };
    try {
      // The first run plans the oldest batch and asks to run again.
      expect(await sweep()).toEqual({ again: { afterSeconds: 1 } });
      expect(planned[0]).toHaveLength(SWEEP_BATCH);
      // Its continuation plans the rest, not the same batch again, and the chain ends.
      expect(await sweep()).toBeUndefined();
      expect(planned[1]).toHaveLength(5);
      expect(new Set([...(planned[0] ?? []), ...(planned[1] ?? [])]).size).toBe(mine.length);
      // A run right after plans none of them again: they wait for a later sweep.
      expect(await sweep()).toBeUndefined();
      expect(planned[2]).toEqual([]);
    } finally {
      // Ended here, so the planned events find nothing to push.
      await commitChange(t.ws.db, {
        actor: t.actor,
        action: 'integrationstest.rows_end',
        object: { kind: 'test', id: recordId },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          tx.query(
            `update tenant.integration_events set state = 'skipped', error_code = 'test'
              where tenant_id = $1::uuid and id = any($2::uuid[])`,
            [tx.tenantId, mine],
          ),
        audit: () => ({}),
        events: () => [{ topic: 'integrationstest.noise', payload: {} }],
      });
    }
  }, 60_000);

  it('no row is left pending, and every record and rule has one vendor object', async () => {
    await drain();
    for (const tenant of tenants) {
      expect(await journal(tenant, `state = 'pending'`)).toEqual([]);
      const sent = await journal(tenant, `state = 'sent'`);
      const byPair = new Map<string, Set<string>>();
      for (const row of sent) {
        const pair = `${row.rule_id}:${row.record_id}`;
        byPair.set(pair, (byPair.get(pair) ?? new Set()).add(row.external_id ?? ''));
      }
      for (const ids of byPair.values()) expect(ids.size).toBe(1);
      // No two pairs share a vendor object either.
      const all = [...byPair.values()].map((s) => [...s][0]);
      expect(new Set(all).size).toBe(all.length);
    }
  }, 60_000);
});

/** A limits map that throws when it is read: a fault after the claim, before any call. */
function throwingLimits(): Readonly<Record<string, number>> {
  return new Proxy(
    {},
    {
      getOwnPropertyDescriptor() {
        throw new Error('kint1 fault');
      },
      get() {
        throw new Error('kint1 fault');
      },
      has() {
        throw new Error('kint1 fault');
      },
    },
  );
}
