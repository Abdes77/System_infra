// Record triggers (docs/design/part-08.md 2.33 to 2.35, 4.5; step T08ES05): a record event starts
// the published, enabled workflows that watch it, in the job `workflows.trigger`, never in the
// save. Created, updated (with and without a `fields` match; `old` from the history entry of the
// event's version) and deleted (where `fields` and `when` are not applied); `when` true and false;
// a field hidden from the principal does not match; a disabled workflow and a tenant without
// `workflows.core` start nothing; a workflow published later is seen once the version changes; a
// repeated event starts no second run. KW5: one record save through the API (`records.update`)
// with every workflow key on and a matching workflow published sends as many statements as the
// same save with the keys off, counted at the database sockets (`pg_stat_statements` is not loaded
// on this machine), and prints `KW5 extraStatements=<n>`.
import { Socket } from 'node:net';
import { type ConfigObject, FEATURE_KEYS } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { type Change, commitChange, type Json, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { WORKFLOWS_TRIGGER_JOB } from '../../src/jobs/workflows-trigger.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { setStepRuntime, setTriggerRuntime } from '../../src/workflows/testing.ts';
import { triggerIndexVersion } from '../../src/workflows/triggers.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

/** A service role that reads and updates deals. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e501';
/** A service role that reads deals without their amount. */
const BLIND_ROLE = '0190f300-0000-7000-8000-00000000e502';
const roles: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_tr_bot',
    rev: 1,
    body: {
      name: { en: 'Trigger bot' },
      grants: {},
      rules: { [DEAL]: { read: { allow: true }, update: { allow: true } } },
    },
  } as ConfigObject,
  {
    id: BLIND_ROLE,
    kind: 'role',
    key: 'x_wf_tr_blind',
    rev: 1,
    body: {
      name: { en: 'No amounts' },
      grants: {},
      rules: { [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden' } } },
    },
  } as ConfigObject,
];

type On = ('created' | 'updated' | 'deleted')[];
type RunAs = { kind: 'trigger' } | { kind: 'role'; roleId: string };
const bot: RunAs = { kind: 'role', roleId: BOT_ROLE };
const person: RunAs = { kind: 'trigger' };

/** A workflow on deals with one condition step that is always true and writes nothing. */
function workflow(
  key: string,
  trigger: { on: On; fields?: string[]; when?: string },
  runAs: RunAs,
  enabled = true,
): ConfigObject {
  const stepId = newId();
  return {
    id: newId(),
    kind: 'workflow',
    key: `x_wf_tr_${key}`,
    rev: 1,
    body: {
      name: { en: key },
      enabled,
      trigger: {
        kind: 'record',
        typeId: DEAL,
        on: trigger.on,
        ...(trigger.fields ? { fields: trigger.fields } : {}),
        ...(trigger.when ? { when: { formula: trigger.when } } : {}),
      },
      runAs,
      start: stepId,
      steps: [{ id: stepId, type: 'condition', when: { formula: '1 = 1' } }],
    },
  } as ConfigObject;
}

const W = {
  created: workflow('created', { on: ['created'] }, bot),
  updated: workflow('updated', { on: ['updated'] }, bot),
  stage: workflow('stage', { on: ['updated'], fields: [STAGE] }, person),
  raised: workflow('raised', { on: ['updated'], when: 'probability > old.probability' }, person),
  likely: workflow('likely', { on: ['created'], when: 'probability > 50' }, bot),
  deleted: workflow('deleted', { on: ['deleted'], fields: [STAGE], when: '1 = 2' }, bot),
  disabled: workflow('disabled', { on: ['created', 'updated'] }, bot, false),
  disabledGone: workflow('disabled_gone', { on: ['deleted'] }, bot, false),
  amount: workflow('amount', { on: ['updated'], fields: [AMOUNT] }, bot),
  blind: workflow(
    'blind',
    { on: ['updated'], fields: [AMOUNT] },
    { kind: 'role', roleId: BLIND_ROLE },
  ),
};
type Name = keyof typeof W;
const nameOf = new Map(Object.entries(W).map(([k, o]) => [o.id, k as Name]));
/** A workflow published later (the republish case). */
const LATE = workflow('late', { on: ['created'] }, bot);
nameOf.set(LATE.id, 'late' as Name);

const WORKFLOW_KEYS = FEATURE_KEYS.filter((k) => k.startsWith('workflows.'));
const keys = (on: boolean) => Object.fromEntries(WORKFLOW_KEYS.map((k) => [k, on]));

let on: Workspace;
let off: Workspace;
let sales: RecordStore;
let admin: RecordStore;
let offSales: RecordStore;
const app = { current: null as ReturnType<typeof testApp> | null };
const seedActor = { userId: null, staffId: null, requestId: 'wf-triggers-test' };

beforeAll(async () => {
  [on, off] = await Promise.all([
    crmWorkspace('standard', [...roles, ...Object.values(W)]),
    crmWorkspace('standard', [...roles, ...Object.values(W)]),
  ]);
  await overrideFeatures(on.tenantId, keys(true));
  await overrideFeatures(off.tenantId, keys(false));
  // Made after the overrides: the app and the readers read them.
  app.current = testApp();
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  setTriggerRuntime(runtimeReader());
  const storeOf = async (ws: Workspace, userId: string) =>
    (await principalOf(ws.db, { kind: 'user', userId, roleId: null }, 'wf-triggers-test')).store;
  sales = await storeOf(on, on.members.sales.userId);
  admin = await storeOf(on, on.members.admin.userId);
  offSales = await storeOf(off, off.members.sales.userId);
}, 60_000);

afterAll(async () => {
  setStepRuntime(null);
  setTriggerRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [
      [on.tenantId, off.tenantId],
    ]),
  );
  resetJobs();
}, 30_000);

const runJobs = (ws: Workspace = on) =>
  runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

type Values = Parameters<RecordStore['create']>[1]['values'];
const deal = (store: RecordStore, name: string, values: Record<string, unknown> = {}) =>
  store.create(DEAL, { values: { [NAME]: name, [STAGE]: 'lead', ...values } as Values });
const update = (store: RecordStore, row: RecordRow, values: Record<string, unknown>) =>
  store.update(DEAL, row.id, { expectedVersion: row.version, values: values as Values });

const asOwner = <T>(
  ws: Workspace,
  fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>,
): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });

interface RunSeen {
  name: string;
  version: number;
  event: string;
  depth: number;
  startedBy: string | null;
  triggerKey: string;
}
/** The runs of a record, oldest version first, by workflow name. */
const runsOf = (recordId: string, ws: Workspace = on): Promise<RunSeen[]> =>
  asOwner(ws, async (tx) => {
    const rows = await tx.query(
      `select workflow_id::text as workflow_id, record_version, event, depth,
              started_by::text as started_by, trigger_key
         from tenant.workflow_runs where tenant_id = $1::uuid and record_id = $2::uuid
        order by record_version, workflow_id`,
      [tx.tenantId, recordId],
    );
    return rows.map((r) => ({
      name: nameOf.get(r.workflow_id as string) ?? String(r.workflow_id),
      version: Number(r.record_version),
      event: r.event as string,
      depth: Number(r.depth),
      startedBy: (r.started_by as string | null) ?? null,
      triggerKey: r.trigger_key as string,
    }));
  });
/** The names of the workflows started for version `version` of a record, sorted. */
const startedAt = async (recordId: string, version: number, ws: Workspace = on) =>
  (await runsOf(recordId, ws))
    .filter((r) => r.version === version)
    .map((r) => r.name)
    .sort();

describe('record triggers', () => {
  it('a save starts nothing by itself; the trigger job starts the created workflows', async () => {
    const row = await deal(sales, 'Created', { [PROBABILITY]: 80 });
    expect(await runsOf(row.id)).toEqual([]);
    await runJobs();
    const runs = await runsOf(row.id);
    expect(runs.map((r) => r.name).sort()).toEqual(['created', 'likely']);
    for (const run of runs) {
      expect(run).toMatchObject({ event: 'created', depth: 1, startedBy: on.members.sales.userId });
      expect(run.triggerKey).toMatch(/^rec:[0-9a-f-]{36}$/);
    }
  }, 30_000);

  it('when false starts nothing', async () => {
    const row = await deal(sales, 'Unlikely', { [PROBABILITY]: 10 });
    await runJobs();
    expect(await startedAt(row.id, 1)).toEqual(['created']);
  }, 30_000);

  it('updated: the fields filter and old come from the history entry of the version', async () => {
    // The job reads the record's other values as they are when it runs (2.35), so each save is
    // followed by its job, as within seconds of a save.
    const row = await deal(sales, 'Updated', { [PROBABILITY]: 10 });
    // Version 2: the stage and a higher probability.
    const v2 = await update(sales, row, { [STAGE]: 'won', [PROBABILITY]: 20 });
    await runJobs();
    // Version 3: a lower probability, the stage as it is.
    const v3 = await update(sales, v2, { [PROBABILITY]: 5 });
    await runJobs();
    // Version 4: a higher probability again, the stage as it is.
    await update(sales, v3, { [PROBABILITY]: 30 });
    await runJobs();
    expect(await startedAt(row.id, 2)).toEqual(['raised', 'stage', 'updated']);
    expect(await startedAt(row.id, 3)).toEqual(['updated']);
    expect(await startedAt(row.id, 4)).toEqual(['raised', 'updated']);
    for (const run of (await runsOf(row.id)).filter((r) => r.version > 1)) {
      expect(run).toMatchObject({ event: 'updated', depth: 1, startedBy: on.members.sales.userId });
    }
  }, 30_000);

  it('a field hidden from the principal is not in the history entry, so it does not match', async () => {
    const row = await deal(admin, 'Amount', { [AMOUNT]: { amount: 100, currency: 'EUR' } });
    await update(admin, row, { [AMOUNT]: { amount: 200, currency: 'EUR' } });
    await runJobs();
    expect(await startedAt(row.id, 2)).toEqual(['amount', 'updated']);
  }, 30_000);

  it('deleted: fields and when are not applied; a disabled workflow starts nothing', async () => {
    const row = await deal(admin, 'Deleted');
    await admin.remove(DEAL, row.id, { expectedVersion: row.version });
    await runJobs();
    expect(await startedAt(row.id, 1)).toEqual(['created']);
    const gone = await runsOf(row.id);
    expect(gone.filter((r) => r.event === 'deleted').map((r) => r.name)).toEqual(['deleted']);
    expect(gone.map((r) => r.name)).not.toContain('disabled');
    expect(gone.map((r) => r.name)).not.toContain('disabledGone');
  }, 30_000);

  it('a tenant without workflows.core starts nothing', async () => {
    const row = await deal(offSales, 'Off', { [PROBABILITY]: 90 });
    await update(offSales, row, { [STAGE]: 'won', [PROBABILITY]: 95 });
    const ran = await runJobs(off);
    expect(ran.some((r) => r.job === WORKFLOWS_TRIGGER_JOB)).toBe(true);
    expect(await runsOf(row.id, off)).toEqual([]);
  }, 30_000);

  it('a workflow published later is seen once the version changes', async () => {
    const before = await deal(sales, 'Before');
    await runJobs();
    const version = triggerIndexVersion(on.tenantId);
    expect(version).not.toBeNull();
    expect(await startedAt(before.id, 1)).toEqual(['created']);
    const draft = await getDraft(on.db);
    const view = await applyDraftOps(on.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: { id: LATE.id, kind: LATE.kind, key: LATE.key, body: LATE.body },
        } as never,
      ],
    });
    const info = await publish(on.db, seedActor, {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    const after = await deal(sales, 'After');
    await runJobs();
    expect(await startedAt(after.id, 1)).toEqual(['created', 'late']);
    expect(triggerIndexVersion(on.tenantId)).toBe(info.version);
    expect(info.version).toBeGreaterThan(version as number);
  }, 30_000);

  it('a repeated event starts no second run', async () => {
    const row = await deal(sales, 'Twice');
    await runJobs();
    expect(await startedAt(row.id, 1)).toEqual(['created', 'late']);
    const [event] = await asOwner(on, (tx) =>
      tx.query(
        `select id::text as id, topic, payload, created_at from tenant.outbox
          where tenant_id = $1::uuid and topic = 'record.created' and payload->>'id' = $2`,
        [tx.tenantId, row.id],
      ),
    );
    expect(event).toBeDefined();
    const job = jobByName(WORKFLOWS_TRIGGER_JOB);
    if (!job || !event) throw new Error('no job or no event');
    // The same event delivered again (a crash after the commit, a second worker): its handler
    // runs as the runner would run it, and commits on its own.
    const ctx: JobContext = {
      job: job.name,
      tenantId: on.tenantId,
      attempt: 2,
      lastAttempt: false,
      signal: new AbortController().signal,
      remainingMs: () => 20_000,
      db: on.db,
      actor: { userId: null, staffId: null, requestId: 'job:repeat' },
      event: {
        id: event.id as string,
        topic: event.topic as string,
        payload: event.payload as Json,
        createdAt: new Date(event.created_at as string),
      },
      idempotencyKey: `${job.name}:${event.id}`,
      commit: <T>(change: Change<T>) => commitChange(on.db, change),
    };
    await job.handler(ctx);
    await job.handler(ctx);
    expect(await startedAt(row.id, 1)).toEqual(['created', 'late']);
  }, 30_000);
});

// ---------- KW5 ----------

/** The pg frontend messages that run a statement: Execute (extended protocol) and Query (simple). */
const EXECUTE = 0x45;
const QUERY = 0x51;
const FRONTEND = new Set([...'BCDEFHPQSXpdcf'].map((c) => c.charCodeAt(0)));

/**
 * The statements in one write to a socket: the Execute and Query messages, when the write is a
 * whole number of pg frontend messages (a write that is not is no statement of ours: 0).
 */
function statementsIn(chunk: unknown): number {
  if (!(chunk instanceof Uint8Array)) return 0;
  const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  let count = 0;
  let at = 0;
  while (at < buf.length) {
    if (at + 5 > buf.length) return 0;
    const type = buf[at] as number;
    const length = buf.readInt32BE(at + 1);
    if (!FRONTEND.has(type) || length < 4 || at + 1 + length > buf.length) return 0;
    if (type === EXECUTE || type === QUERY) count += 1;
    at += 1 + length;
  }
  return count;
}

/** Counts the statements this process sends while `fn` runs (every socket, every client). */
async function countStatements(fn: () => Promise<void>): Promise<number> {
  const proto = Socket.prototype as unknown as { write: (...args: unknown[]) => boolean };
  const own = Object.getOwnPropertyDescriptor(proto, 'write');
  const original = proto.write;
  let count = 0;
  proto.write = function write(this: Socket, ...args: unknown[]): boolean {
    count += statementsIn(args[0]);
    return original.apply(this, args);
  };
  try {
    await fn();
  } finally {
    if (own) Object.defineProperty(proto, 'write', own);
    else delete (proto as { write?: unknown }).write;
  }
  return count;
}

/** The saves counted per tenant, after two that warm the caches. */
const SAVES_COUNTED = 5;

describe('KW5: a save gains no statement', () => {
  it('records.update with every workflow key on and a matching workflow, against the keys off', async () => {
    const client = app.current;
    if (!client) throw new Error('no app');
    const saves = async (ws: Workspace): Promise<{ counts: number[]; id: string }> => {
      const as = client.as(ws.members.admin.session, ws.host);
      const created = await as.call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'KW5', [STAGE]: 'lead', [PROBABILITY]: 1 },
      });
      expect(created.status).toBe(200);
      let row = created.data as { id: string; version: number };
      const counts: number[] = [];
      // Two saves warm the caches; the next SAVES_COUNTED are counted.
      for (let i = 0; i < 2 + SAVES_COUNTED; i += 1) {
        let res: Awaited<ReturnType<typeof as.call>> | undefined;
        const n = await countStatements(async () => {
          res = await as.call('records.update', {
            typeId: DEAL,
            id: row.id,
            expectedVersion: row.version,
            values: { [PROBABILITY]: 2 + i },
          });
        });
        expect(res?.status).toBe(200);
        row = res?.data as { id: string; version: number };
        if (i >= 2) counts.push(n);
      }
      return { counts, id: row.id };
    };
    const { counts: withKeys, id } = await saves(on);
    const { counts: withoutKeys } = await saves(off);
    // A save's own statements are the same every time; what else this process sends meanwhile
    // (a 30 s cache of the tenant's state or of a session running out on a slow machine) only
    // adds one now and then, on either tenant. So the typical save (the median) and the leanest
    // one (the minimum) are compared: a statement the keys added to the save is in every count,
    // so it moves both.
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
    expect(Math.min(...withKeys)).toBeGreaterThan(0);
    const extra = median(withKeys) - median(withoutKeys);
    process.stdout.write(`KW5 extraStatements=${extra}\n`);
    process.stdout.write(
      `KW5 statements per save: keys on ${withKeys.join(', ')}; keys off ${withoutKeys.join(', ')}\n`,
    );
    expect(extra).toBe(0);
    expect(Math.min(...withKeys) - Math.min(...withoutKeys)).toBe(0);
    // The save on the tenant with the keys on does start the matching workflow, in the job.
    await runJobs();
    expect((await runsOf(id)).filter((r) => r.name === 'updated')).toHaveLength(2 + SAVES_COUNTED);
  }, 60_000);
});
