// The job `webhooks.fanout` (design part 9, 2.17, section 5): one outbox event becomes one delivery
// row per endpoint that wants it, `queued` with its job or `held` while the endpoint is paused,
// however often the job runs; none for a rolled-back save, for a workspace without the key or one
// that may only read. An endpoint activated while the job runs gets a `queued` row. A record
// an import wrote gives none, unless its project chose `webhooks`; a person's save always does. A
// save with the key on and a matching endpoint sends as many statements as one with the key off,
// counted at the database sockets, and the test prints `webhooks extraStatements=<n>`.
import {
  type Change,
  commitChange,
  type Json,
  outboxRow,
  type TenantDb,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fanoutJobHooks, registerWebhooksFanoutJob } from '../../src/jobs/webhooks-fanout.ts';
import { type RuntimeReader, runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import {
  defineWebhookEvent,
  removeWebhookEventForTests,
  WEBHOOKS_FANOUT_JOB,
} from '../../src/webhooks/events.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import { addLoad, importDeal, ledger, type MarkWorkspace } from '../intake/mark-support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { countStatements } from '../support/statements.ts';
import {
  addEndpoint,
  asTableOwner,
  clearEndpoints,
  clearQueueOf,
  deliveriesOf,
} from './support.ts';

const PLAIN = 'webhooktest.plain';
const ABOUT = 'webhooktest.about';
const GATED = 'webhooktest.gated';

let on: Workspace;
let off: Workspace;
let deals: RecordStore;
let offDeals: RecordStore;
let states: RuntimeReader;

beforeAll(async () => {
  [on, off] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  await grantFeatures(on.tenantId, ['webhooks.core']);
  resetJobs();
  // Its own job only: `webhooks.deliver` would send or end the rows these cases read.
  registerWebhooksFanoutJob();
  states = runtimeReader();
  fanoutJobHooks.runtime = states;
  const storeOf = async (ws: Workspace) =>
    (
      await principalOf(
        ws.db,
        { kind: 'user', userId: ws.members.admin.userId, roleId: null },
        'webhook-fanout-test',
      )
    ).store;
  deals = await storeOf(on);
  offDeals = await storeOf(off);
}, 60_000);

afterEach(async () => {
  fanoutJobHooks.runtime = states;
  await clearEndpoints(on.db);
});

afterAll(async () => {
  fanoutJobHooks.runtime = null;
  removeWebhookEventForTests(PLAIN);
  removeWebhookEventForTests(ABOUT);
  removeWebhookEventForTests(GATED);
  await closeJobsHarness();
  await clearQueueOf([on.tenantId, off.tenantId]);
  resetJobs();
}, 30_000);

const runJobs = (ws: Workspace = on) =>
  runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
const deal = (store: RecordStore = deals) =>
  store.create(DEAL, { values: { [NAME]: 'Hooked', [STAGE]: 'lead' } });
const rename = (row: RecordRow) =>
  deals.update(DEAL, row.id, { expectedVersion: row.version, values: { [NAME]: 'Renamed' } });
const statuses = async (recordId: string) =>
  (await deliveriesOf(on.db, recordId)).map((d) => d.status);

/** The outbox event of version `version` of a record, as the runner hands it to a job. */
async function eventOf(db: TenantDb, topic: string, recordId: string) {
  const [row] = await db.read((tx) =>
    tx.query(
      `select id::text as id, topic, payload, created_at from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload->>'id' = $3`,
      [tx.tenantId, topic, recordId],
    ),
  );
  if (!row) throw new Error(`no event ${topic} of ${recordId}`);
  return {
    id: row.id as string,
    topic: row.topic as string,
    payload: row.payload as Json,
    createdAt: new Date(row.created_at as string),
  };
}

describe('webhooks.fanout', () => {
  it('writes one queued row with its job per endpoint that wants the event', async () => {
    const all = await addEndpoint(on.db, { events: ['record.created', 'record.updated'] });
    const typed = await addEndpoint(on.db, { typeIds: [COMPANY, DEAL] });
    await addEndpoint(on.db, { events: ['record.updated', 'record.deleted'], typeIds: [COMPANY] });
    await addEndpoint(on.db, { typeIds: [COMPANY] });
    await addEndpoint(on.db, { status: 'disabled' });
    const row = await deal();
    expect(await deliveriesOf(on.db, row.id)).toEqual([]);
    await runJobs();

    const event = await eventOf(on.db, 'record.created', row.id);
    const seen = await deliveriesOf(on.db, row.id);
    expect(seen.map((d) => d.endpointId).sort()).toEqual([all, typed].sort());
    for (const d of seen) {
      expect(d).toMatchObject({
        eventId: event.id,
        topic: 'record.created',
        typeId: DEAL,
        recordId: row.id,
        status: 'queued',
        attempts: 0,
        createdAt: event.createdAt,
      });
      expect(d.nextAt?.getTime()).toBeGreaterThanOrEqual(event.createdAt.getTime());
      // Its own job, queued by name, and nothing but the delivery's id in it.
      const job = await on.db.read((tx) => outboxRow(tx, d.outboxId as string));
      expect(job).toMatchObject({
        topic: 'job.webhooks.deliver',
        payload: { deliveryId: d.id },
        processedAt: null,
      });
    }
    expect(new Set(seen.map((d) => d.outboxId)).size).toBe(2);
  });

  it('takes updates and deletions by the event list of the endpoint', async () => {
    await addEndpoint(on.db, { events: ['record.updated', 'record.deleted'], typeIds: [DEAL] });
    const row = await deal();
    const next = await rename(row);
    await deals.remove(DEAL, row.id, { expectedVersion: next.version });
    await runJobs();
    const seen = await deliveriesOf(on.db, row.id);
    expect(seen.map((d) => d.topic).sort()).toEqual(['record.deleted', 'record.updated']);
  });

  it('holds the row of a paused endpoint, without a job', async () => {
    await addEndpoint(on.db, { status: 'paused' });
    const row = await deal();
    await runJobs();
    expect(await deliveriesOf(on.db, row.id)).toMatchObject([
      { status: 'held', nextAt: null, outboxId: null, attempts: 0 },
    ]);
  });

  it('writes one row and one job however often it runs, also at the same time', async () => {
    const endpointId = await addEndpoint(on.db);
    const row = await deal();
    const event = await eventOf(on.db, 'record.created', row.id);
    const job = jobByName(WEBHOOKS_FANOUT_JOB);
    if (!job) throw new Error('no job');
    // A crash after the commit or a second worker: the handler as the runner runs it.
    const ctx: JobContext = {
      job: job.name,
      tenantId: on.tenantId,
      attempt: 2,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: on.db,
      actor: { userId: null, staffId: null, requestId: 'job:repeat' },
      event,
      idempotencyKey: `${job.name}:${event.id}`,
      commit: <T>(change: Change<T>) => commitChange(on.db, change),
    };
    await Promise.all([job.handler(ctx), job.handler(ctx)]);
    await job.handler(ctx);
    await runJobs();
    const seen = await deliveriesOf(on.db, row.id);
    expect(seen).toMatchObject([{ endpointId, status: 'queued' }]);
    const [made] = await on.db.read((tx) =>
      tx.query(
        `select
           (select count(*)::int from tenant.outbox where tenant_id = $1::uuid
             and topic = 'job.webhooks.deliver' and payload->>'deliveryId' = $2) as jobs,
           (select count(*)::int from tenant.outbox where tenant_id = $1::uuid
             and topic = 'webhook.queue' and payload->>'eventId' = $3) as commits`,
        [tx.tenantId, seen[0]?.id, event.id],
      ),
    );
    expect(made).toEqual({ jobs: 1, commits: 1 });
  });

  it('gives nothing for a save that was rolled back', async () => {
    await addEndpoint(on.db);
    const id = newId();
    await expect(
      inChange(on.db, async (tx) => {
        await writeEvent(tx, {
          topic: 'record.created',
          payload: { typeId: DEAL, id, version: 1 },
        });
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    await runJobs();
    expect(await deliveriesOf(on.db, id)).toEqual([]);
  });

  it('gives nothing for a workspace without the key', async () => {
    await addEndpoint(off.db);
    const row = await deal(offDeals);
    await runJobs(off);
    expect(await deliveriesOf(off.db)).toEqual([]);
    // Nor when the runner's own check passes and only the billing state takes the key away.
    await addEndpoint(on.db);
    fanoutJobHooks.runtime = {
      async get(tenantId) {
        const state = await states.get(tenantId);
        if (!state) return null;
        return { ...state, features: state.features.filter((key) => key !== 'webhooks.core') };
      },
    };
    const mine = await deal();
    await runJobs();
    expect(await statuses(mine.id)).toEqual([]);
    expect(row.id).not.toBe(mine.id);
  });

  it.each(['restricted', 'shut'] as const)(
    'gives nothing for a workspace in stage %s',
    async (stage) => {
      await addEndpoint(on.db);
      await addEndpoint(on.db, { status: 'paused' });
      fanoutJobHooks.runtime = {
        async get(tenantId) {
          const state = await states.get(tenantId);
          return state && { ...state, billing: { ...state.billing, stage } };
        },
      };
      const row = await deal();
      await runJobs();
      expect(await statuses(row.id)).toEqual([]);
      // Control: the same workspace in its own stage gets rows again.
      fanoutJobHooks.runtime = states;
      const later = await deal();
      await runJobs();
      expect((await statuses(later.id)).sort()).toEqual(['held', 'queued']);
    },
  );

  it('gives nothing for a record event that names no record', async () => {
    await addEndpoint(on.db);
    const before = (await deliveriesOf(on.db)).length;
    await inChange(on.db, (tx) =>
      writeEvent(tx, { topic: 'record.created', payload: { typeId: DEAL } }),
    );
    const ran = await runJobs();
    expect(ran.filter((r) => r.job === WEBHOOKS_FANOUT_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect(await deliveriesOf(on.db)).toHaveLength(before);
  });

  it("takes a module's own event with one definition, while its feature is on", async () => {
    const def = {
      labelKey: 'event.record.created',
      subject: () => null,
      payload: async () => ({}),
    };
    defineWebhookEvent({ ...def, topic: PLAIN, feature: 'core' });
    defineWebhookEvent({ ...def, topic: GATED, feature: 'api.keys' });
    const every = await addEndpoint(on.db, { events: [PLAIN, GATED] });
    // An event about no record is not of one of the types an endpoint asks for.
    await addEndpoint(on.db, { events: [PLAIN, GATED], typeIds: [DEAL] });
    const ids = await inChange(on.db, async (tx) => [
      await writeEvent(tx, { topic: PLAIN, payload: {} }),
      await writeEvent(tx, { topic: GATED, payload: {} }),
    ]);
    await runJobs();
    const seen = (await deliveriesOf(on.db)).filter((d) => ids.includes(d.eventId));
    expect(seen).toMatchObject([
      { eventId: ids[0], endpointId: every, topic: PLAIN, typeId: null, recordId: null },
    ]);
  });

  it('queues, never holds, for an endpoint activated while the job runs', async () => {
    const endpointId = await addEndpoint(on.db, { status: 'paused' });
    const row = await deal();
    let running: Promise<unknown> = Promise.resolve();
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [on.tenantId]);
      const [me] = await c.query<{ pid: number }>(
        `select pg_backend_pid() as pid from tenant.webhook_endpoints
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [on.tenantId, endpointId],
      );
      running = runJobs();
      // The job has read the endpoint as paused and now waits for this transaction.
      const deadline = Date.now() + 5_000;
      let waits = false;
      while (!waits && Date.now() < deadline) {
        const found = await c.query(
          'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
          [me?.pid],
        );
        waits = found.length > 0;
      }
      expect(waits).toBe(true);
      await c.query(
        `update tenant.webhook_endpoints set status = 'active'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [on.tenantId, endpointId],
      );
      await c.query('commit');
    });
    await running;
    const [seen] = await deliveriesOf(on.db, row.id);
    expect(seen).toMatchObject({ endpointId, status: 'queued' });
    expect(seen?.outboxId).not.toBeNull();
    expect(seen?.nextAt).not.toBeNull();
  });

  it('left no queued row of the cases above without its time and its job', async () => {
    const queued = (await deliveriesOf(on.db)).filter((d) => d.status === 'queued');
    expect(queued.length).toBeGreaterThan(5);
    expect(queued.filter((d) => d.nextAt === null || d.outboxId === null)).toEqual([]);
  });
});

describe('what an import wrote', () => {
  let ws: MarkWorkspace;
  /** Its project chose `webhooks`. */
  let asked: MarkWorkspace['quiet'];
  beforeAll(async () => {
    ws = {
      ...on,
      store: deals,
      quiet: await addLoad(on, []),
      loud: await addLoad(on, ['workflows']),
    };
    asked = await addLoad(on, ['webhooks']);
  });
  /** The deliveries of a record, as `<topic> <status>`. */
  const sent = async (recordId: string) =>
    (await deliveriesOf(on.db, recordId)).map((d) => `${d.topic} ${d.status}`).sort();
  const EVERY = ['record.created', 'record.updated', 'record.deleted'];
  /** Writes with the id of a ledger row of `load`; `undo`: with that of its undo. */
  const claim = async (load: MarkWorkspace['quiet'], recordId: string, undo = false) => {
    const commandId = newId();
    await ledger(ws, [
      {
        run_id: load.runId,
        record_id: recordId,
        ...(undo
          ? {
              command_id: newId(),
              state: 'written',
              written_version: 1,
              undo_command_id: commandId,
            }
          : { command_id: commandId }),
      },
    ]);
    return commandId;
  };

  it('queues and holds nothing by default, everything with `webhooks`, and an ordinary save always', async () => {
    await addEndpoint(on.db, { events: EVERY });
    await addEndpoint(on.db, { events: EVERY, status: 'paused' });
    const both = (topic: string) => [`${topic} held`, `${topic} queued`];
    const quiet = await importDeal(ws, ws.quiet);
    const others = await importDeal(ws, ws.loud);
    const loud = await importDeal(ws, asked);
    const byHand = await deal();
    const withId = await deals.create(DEAL, {
      commandId: newId(),
      values: { [NAME]: 'Hooked', [STAGE]: 'lead' },
    });
    await runJobs();
    expect(await sent(quiet)).toEqual([]);
    expect(await sent(others), 'an import that sets off workflows alone').toEqual([]);
    for (const id of [loud, byHand.id, withId.id]) {
      expect(await sent(id)).toEqual(both('record.created'));
    }
    // Nothing was written for the quiet ones: no change of the job names their events.
    const event = await eventOf(on.db, 'record.created', quiet);
    const commits = await on.db.read((tx) =>
      tx.query(
        `select 1 from tenant.outbox where tenant_id = $1::uuid
           and topic = 'webhook.queue' and payload->>'eventId' = $2`,
        [tx.tenantId, event.id],
      ),
    );
    expect(commits).toEqual([]);
  });

  it("queues a person's later change of an imported record, not the import's nor its undo", async () => {
    await addEndpoint(on.db, { events: EVERY });
    const change = (id: string, expectedVersion: number, commandId?: string) =>
      deals.update(DEAL, id, {
        expectedVersion,
        values: { [NAME]: `Version ${expectedVersion + 1}` },
        ...(commandId ? { commandId } : {}),
      });
    const touched = await importDeal(ws, ws.quiet);
    await change(touched, 1);
    await change(touched, 2, newId());
    const left = await importDeal(ws, ws.quiet);
    await change(left, 1, await claim(ws.quiet, left));
    await change(left, 2, await claim(ws.quiet, left, true));
    await deals.remove(DEAL, left, {
      expectedVersion: 3,
      commandId: await claim(ws.quiet, left, true),
    });
    await runJobs();
    expect(await sent(touched)).toEqual(['record.updated queued', 'record.updated queued']);
    expect(await sent(left)).toEqual([]);
  });

  it('TIMPS1-F3: queues a change made with the id of a row the import wrote long ago', async () => {
    await addEndpoint(on.db, { events: EVERY });
    const id = newId();
    const commandId = await claim(ws.quiet, id);
    await deals.create(DEAL, { id, commandId, values: { [NAME]: 'Hooked', [STAGE]: 'lead' } });
    // The row stays without its version; the command log forgets the id, as after 14 days.
    await asTableOwner(on.db, (c) =>
      c.query(
        'delete from tenant.command_log where tenant_id = $1::uuid and command_id = $2::uuid',
        [on.tenantId, commandId],
      ),
    );
    await deals.update(DEAL, id, { expectedVersion: 1, commandId, values: { [NAME]: 'Mine' } });
    await runJobs();
    expect(await sent(id)).toEqual(['record.updated queued']);
  });

  it("a module's own event about an imported record goes out: it is no write of the import", async () => {
    defineWebhookEvent({
      topic: ABOUT,
      feature: 'core',
      labelKey: 'event.record.created',
      subject: (payload) => {
        const { typeId, id } = payload as { typeId: string; id: string };
        return { typeId, recordId: id };
      },
      payload: async () => ({}),
    });
    await addEndpoint(on.db, { events: ['record.created', ABOUT] });
    const id = await importDeal(ws, ws.quiet);
    await inChange(on.db, (tx) =>
      writeEvent(tx, { topic: ABOUT, payload: { typeId: DEAL, id, version: 1 } }),
    );
    await runJobs();
    expect(await sent(id)).toEqual([`${ABOUT} queued`]);
  });
});

/** The saves counted per workspace, after two that warm the caches. */
const SAVES_COUNTED = 5;

describe('a save gains no statement', () => {
  it('records.update with the key on and a matching endpoint, against the key off', async () => {
    const client = testApp();
    const saves = async (ws: Workspace): Promise<{ counts: number[]; id: string }> => {
      await addEndpoint(ws.db, { events: ['record.updated'], typeIds: [DEAL] });
      const as = client.as(ws.members.admin.session, ws.host);
      const created = await as.call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Counted', [STAGE]: 'lead', [PROBABILITY]: 1 },
      });
      expect(created.status).toBe(200);
      let row = created.data as { id: string; version: number };
      const counts: number[] = [];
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
    const { counts: withKey, id } = await saves(on);
    const { counts: withoutKey } = await saves(off);
    // As in `../workflows/triggers.test.ts` (KW5): a statement of the save's own is in every
    // count, one of a cache that ran out is in one, so the median and the minimum are compared.
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
    expect(Math.min(...withKey)).toBeGreaterThan(0);
    const extra = median(withKey) - median(withoutKey);
    process.stdout.write(`webhooks extraStatements=${extra}\n`);
    expect(extra).toBe(0);
    expect(Math.min(...withKey) - Math.min(...withoutKey)).toBe(0);
    // The saves did match: the job makes their deliveries.
    await runJobs();
    expect(await statuses(id)).toEqual(Array(2 + SAVES_COUNTED).fill('queued'));
  });
});
