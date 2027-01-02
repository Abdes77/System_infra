// A small limit on records holds exactly, whichever way a record is made (TOF1S07b; Q42.108;
// docs/design/part-42.md 4.4). One company at 500 records with `limits.enforce_quotas` 1 while the
// installation only observes: each way adds the 500th, is refused the 501st, and adds again at once
// when one record is deleted. Many at the same moment pass the limit by at most one less than they
// are. Where the limit is larger than 5,000 or only counted, no record is counted.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordStore, SchemaView } from '@erp/records';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecords, testRecordTable } from '@erp/records/testing';
import { call } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmProposal, ProposalRefusal } from '../../src/ai/actions.ts';
import { createConversation, digestOf } from '../../src/ai/conversations.ts';
import { runAction } from '../../src/assistant/run.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import { ingestHooks, ingestStaged } from '../../src/inbox/ingest.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { INBOX_SWEEP_JOB, sweepInbox } from '../../src/inbox/sweep.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { EXACT_RECORDS_MAX, quotaRefusal } from '../../src/limits/quota.ts';
import { liveRecordsOf } from '../../src/limits/record-count.ts';
import { isRecordsFull, setRecordRoomLimits } from '../../src/limits/record-room.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { procedures } from '../../src/procedures/index.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { bookSlot } from '../../src/schedule/book.ts';
import {
  applyCalendlyDelivery,
  parseCalendlyDelivery,
} from '../../src/schedule/calendly-events.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { contextOf } from '../ai/actions-support.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { contextOf as requestContextOf } from '../assistant/support.ts';
import { type FireWorld, fireWorld, replyOf, rowsOf } from '../import-schedules/fire-support.ts';
import {
  addChannel,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  testMessage,
} from '../inbox/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { portalCall, setLimits } from '../portal/limits-support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { calendlyInviteeDelivery } from '../schedule/calendly-fixtures.ts';
import { holdsOf, type ScheduleTenant, setRules, testRules } from '../schedule/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** How often the records of a company were counted, and how far. */
const counted = vi.hoisted(() => ({ calls: [] as number[] }));
vi.mock('../../src/limits/record-count.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/limits/record-count.ts')>();
  return {
    ...real,
    liveRecordsOf: (tenantId: string) => {
      const count = real.liveRecordsOf(tenantId);
      return (atMost: number) => {
        counted.calls.push(atMost);
        return count(atMost);
      };
    },
  };
});

const LIMIT = 500;
const HOLDS = { 'records.count': LIMIT, 'limits.enforce_quotas': 1 };
const allow = { allow: true };
const everything = { read: allow, create: allow, update: allow, delete: allow };
const [VISITOR, BOT, COPIES, STEP] = Array.from({ length: 4 }, newId) as [
  string,
  string,
  string,
  string,
];
const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const objects = [
  object(VISITOR, 'role', 'x_exact_visitor', {
    name: { en: 'Visitor' },
    audience: 'portal',
    grants: {},
    rules: { [DEAL]: everything },
  }),
  object(BOT, 'role', 'x_exact_bot', {
    name: { en: 'Bot' },
    grants: {},
    rules: { [DEAL]: everything },
  }),
  object(COPIES, 'workflow', 'x_exact_copy', {
    name: { en: 'Copy' },
    enabled: true,
    start: STEP,
    trigger: { kind: 'button', typeId: DEAL },
    runAs: { kind: 'role', roleId: BOT },
    steps: [
      {
        id: STEP,
        type: 'createRecord',
        typeId: DEAL,
        values: { [NAME]: { formula: '"Copy of " & name' }, [STAGE]: { formula: 'stage' } },
      },
    ],
  }),
];

const actor = { userId: null, staffId: null, requestId: 'exact-count-test' };
const dealOf = (name: string) => ({ [NAME]: name, [STAGE]: 'lead' });

/** A company whose records a test counts and fills up, past every quota. */
interface Filled {
  db: TenantDb;
  schema: SchemaView;
  store: RecordStore;
  typeId: string;
  /** The records a test added to fill the company up, and nothing else names. */
  added: string[];
}
const filledOf = (db: TenantDb, schema: SchemaView, typeId: string): Filled => ({
  db,
  schema,
  store: createRecordStore({ db, schema, policy: systemPolicy(), actor }),
  typeId,
  added: [],
});
const liveOf = ({ db }: Filled) => liveRecordsOf(db.tenantId)(100_000);
/**
 * Adds records, or deletes ones it added, until the company has exactly `n`. One record is deleted
 * as a person deletes it; more at once, which only prepare a case, by one statement.
 */
async function fillTo(c: Filled, n: number): Promise<void> {
  const missing = n - (await liveOf(c));
  if (missing > 0) {
    const items = Array.from({ length: missing }, () => ({ values: {} }));
    const made = await insertRawRecords(c.db, c.typeId, items, c.schema);
    c.added.push(...made.map((row) => row.id));
  } else if (missing < 0) {
    const gone = c.added.splice(missing);
    const [only] = gone;
    if (gone.length === 1 && only) await c.store.remove(c.typeId, only, { expectedVersion: 1 });
    else {
      await inChange(c.db, (tx) =>
        tx.query(
          `update ${testRecordTable()} set deleted_at = now()
            where tenant_id = $1::uuid and id = any($2::uuid[])`,
          [tx.tenantId, gone],
        ),
      );
    }
  }
  expect(await liveOf(c)).toBe(n);
}
/** `way` makes one record and answers whether it was made. */
async function holdsAtTheLimit(c: Filled, way: () => Promise<boolean>): Promise<void> {
  await fillTo(c, LIMIT - 1);
  expect(await way(), 'the 500th').toBe(true);
  expect(await liveOf(c)).toBe(LIMIT);
  expect(await way(), 'the 501st').toBe(false);
  expect(await liveOf(c)).toBe(LIMIT);
  await fillTo(c, LIMIT - 1);
  expect(await way(), 'after one deletion').toBe(true);
  expect(await liveOf(c)).toBe(LIMIT);
}

let ws: Workspace;
let c: Filled;
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, {
    'records.csv': true,
    'api.keys': true,
    'workflows.core': true,
    'inbox.core': true,
    'schedule.core': true,
    portal: true,
  });
  await setLimits(ws.tenantId, HOLDS);
  c = filledOf(ws.db, await publishedSchema(ws.tenantId), DEAL);
  app = testApp();
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  setRecordRoomLimits(null);
}, 120_000);
beforeEach(() => {
  counted.calls.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  setStepRuntime(null);
  setRecordRoomLimits(null);
  await closeJobsHarness();
  resetJobs();
  await purgeTenant(ws.tenantId);
}, 60_000);

const admin = () => app.as(ws.members.admin.session, ws.host);

describe('at a limit of 500 the 501st record is refused', () => {
  it('one by one, by a member', async () => {
    await holdsAtTheLimit(c, async () => {
      const res = await answer<{ code?: string; data?: unknown }>(
        admin().call('records.create', { typeId: DEAL, values: dealOf('One') }),
      );
      if (res.status === 200) return true;
      expect([res.status, res.data]).toMatchObject([
        402,
        { code: 'QUOTA_EXCEEDED', data: { key: 'records.count', used: LIMIT, limit: LIMIT } },
      ]);
      return false;
    });
  });

  it('by a direct import, all its rows or none', async () => {
    const rows = (n: number) => `name,stage\r\n${'Imported,lead\r\n'.repeat(n)}`;
    const send = (n: number) =>
      admin().call('records.importCsv', {
        typeId: DEAL,
        mode: 'create',
        dryRun: false,
        csv: rows(n),
      });
    await holdsAtTheLimit(c, async () => {
      const res = await send(1);
      if (res.status !== 200) expect(res.status).toBe(402);
      return res.status === 200;
    });
    await fillTo(c, LIMIT - 2);
    expect((await send(3)).status).toBe(402);
    expect(await liveOf(c)).toBe(LIMIT - 2);
    expect((await send(2)).status).toBe(200);
  });

  it('by a started import', async () => {
    await holdsAtTheLimit(c, async () => {
      const res = await admin().call('records.importStart', {
        typeId: DEAL,
        mode: 'create',
        csv: 'name,stage\r\nStarted,lead\r\n',
      });
      if (res.status !== 200) expect(res.status).toBe(402);
      await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
      return res.status === 200;
    });
  });

  it('by imports that were taken before one of them was written: the last one ends and says why', async () => {
    await fillTo(c, LIMIT - 5);
    const csv = `name,stage\r\n${'Together,lead\r\n'.repeat(4)}`;
    const ids: string[] = [];
    for (let n = 0; n < 3; n++) {
      const res = await admin().call('records.importStart', { typeId: DEAL, mode: 'create', csv });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      ids.push((res.data as { importId: string }).importId);
    }
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(await liveOf(c)).toBe(LIMIT);
    const ended = await ws.db.read((tx) =>
      tx.query<{ status: string; errors: unknown }>(
        `select status, errors from tenant.imports
          where tenant_id = $1::uuid and id = any($2::uuid[]) order by status`,
        [tx.tenantId, ids],
      ),
    );
    expect(ended.map((e) => e.status)).toEqual(['done', 'failed', 'failed']);
    for (const { errors } of ended.slice(1)) {
      expect(errors).toEqual([{ row: expect.any(Number), field: null, message: 'quota_exceeded' }]);
    }
  });

  it('but never the repeat of a create that was carried out', async () => {
    const { key } = await keyFor(ws, ROLE_IDS.admin);
    const ctx = await requestContextOf(ws.members.admin.session, ws.host);
    const ways: Record<string, (input: object) => Promise<{ ok: boolean; data: unknown }>> = {
      member: async (input) => {
        const res = await admin().call('records.create', input);
        return { ok: res.status === 200, data: res.data };
      },
      key: async (input) => {
        const res = await v1(app, ws.host, key, 'records/create', input);
        return { ok: res.status === 200, data: res.body };
      },
      assistant: async (input) => {
        const res = await runAction(ctx, 'records.create', input, 'confirmed');
        return { ok: res.ok, data: 'data' in res ? res.data : undefined };
      },
    };
    for (const [name, send] of Object.entries(ways)) {
      await fillTo(c, LIMIT - 1);
      const input = { typeId: DEAL, values: dealOf(name), commandId: newId() };
      const first = await send(input);
      expect(first.ok, `${name}: ${JSON.stringify(first.data)}`).toBe(true);
      expect(await send(input), name).toEqual(first);
      // A command of its own is a record of its own.
      expect((await send({ ...input, commandId: newId() })).ok, name).toBe(false);
      expect(await liveOf(c)).toBe(LIMIT);
    }
    // Nor does one open a create whose own input does not carry it.
    const own = { typeId: DEAL, values: dealOf('Other'), commandId: newId() };
    const held = { ...(await requestContextOf(ws.members.admin.session, ws.host)) };
    held.repeats = newId();
    await expect(
      call(procedures.records.create, own, { context: held, path: ['records', 'create'] }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await liveOf(c)).toBe(LIMIT);
    // A command that was carried out opens no other procedure.
    const [ran] = await ws.db.read((tx) =>
      tx.query<{ id: string }>(
        'select command_id::text as id from tenant.command_log where tenant_id = $1::uuid limit 1',
        [tx.tenantId],
      ),
    );
    const csv = 'name,stage\r\nStarted,lead\r\n';
    const start = { typeId: DEAL, mode: 'create', csv, commandId: ran?.id };
    expect((await admin().call('records.importStart', start)).status).not.toBe(200);
    expect(await liveOf(c)).toBe(LIMIT);
  });

  it('by a workflow', async () => {
    const source = await c.store.create(DEAL, { values: dealOf('Source') as never });
    await holdsAtTheLimit(c, async () => {
      const run = await startRun(
        ws.db,
        null,
        {
          workflowId: COPIES,
          trigger: { kind: 'button', recordId: source.id, commandId: newId() },
          startedBy: ws.members.admin.userId,
          depth: 1,
        },
        { runtime: runtimeReader() },
      );
      if (!('runId' in run)) throw new Error(JSON.stringify(run));
      await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
      const [step] = await ws.db.read((tx) =>
        tx.query<{ code: string | null }>(
          `select error_code as code from tenant.workflow_step_runs
            where tenant_id = $1::uuid and run_id = $2::uuid`,
          [tx.tenantId, run.runId],
        ),
      );
      if (step?.code !== null) expect(step?.code).toBe('limit_records');
      return step?.code === null;
    });
  });

  it('by an API key', async () => {
    const { key } = await keyFor(ws, ROLE_IDS.admin);
    await holdsAtTheLimit(c, async () => {
      const res = await v1(app, ws.host, key, 'records/create', {
        typeId: DEAL,
        values: dealOf('By a key'),
      });
      if (res.status !== 200) expect(res.status).toBe(402);
      return res.status === 200;
    });
  });

  it('by a person of the portal, who is told no number', async () => {
    const email = `visitor-${newId().slice(-12)}@exact-count.test`;
    await seedPortalUser({ tenantId: ws.tenantId, email, roleIds: [VISITOR] });
    const host = portalHostFor(ws.host.split('.')[0] as string);
    const { cookie } = await portalSignIn(email, host);
    const portal = portalApp();
    await holdsAtTheLimit(c, async () => {
      const res = await portal.fetch(
        portalCall(host, 'portal.records.create', cookie, {
          typeId: DEAL,
          values: dealOf('By the portal'),
        }),
      );
      if (res.status !== 200) {
        expect(res.status).toBe(402);
        expect(await res.text()).not.toContain(String(LIMIT));
      }
      return res.status === 200;
    });
  });

  it('by the assistant, whose repeated confirm still answers the record it made', async () => {
    const ctx = await contextOf(ws, ws.members.admin, ['ai.chat', 'ai.history', 'ai.actions'], {
      limits: HOLDS,
    });
    const propose = async () => {
      const draft = {
        id: newId(),
        commandId: newId(),
        action: {
          kind: 'create' as const,
          typeId: DEAL,
          recordId: newId(),
          values: dealOf('Proposed') as never,
        },
      };
      await createConversation(
        ws.db,
        { ...ctx.actor, userId: ctx.user.id },
        {
          accessDigest: digestOf(ctx),
          messageId: newId(),
          text: 'Please',
          answer: {
            parts: [{ kind: 'proposal', proposalId: draft.id }],
            stopped: 'done',
            grounds: {},
            groundsOverflow: false,
            model: 'stand-in',
            tokens: 1,
            proposals: [draft],
          },
          keepDays: 1,
        },
      );
      return draft.id;
    };
    let made = '';
    await holdsAtTheLimit(c, async () => {
      const id = await propose();
      try {
        await confirmProposal(ctx, id);
        made = id;
        return true;
      } catch (error) {
        expect(error).toBeInstanceOf(ProposalRefusal);
        expect(error).toMatchObject({ code: 'quota' });
        return false;
      }
    });
    expect(await confirmProposal(ctx, made)).toMatchObject({ typeId: DEAL });
  });

  it('by inbound mail, which waits as it arrived, and by a reply', async () => {
    const t: InboxTenant = {
      tenantId: ws.tenantId,
      db: ws.db,
      schema: c.schema,
      bindings: await bindInbox(ws.db, actor, c.schema),
    };
    const channel = await addChannel(t, 'test');
    const from = `visitor-${newId()}`;
    const receive = async () => {
      const message = testMessage({ from, text: 'Hello again' });
      const { messageId } = await stageInbound(t.db, channel, message);
      await ingestStaged(jobContext(t, messageId));
      return messageId;
    };
    // The first message makes a lead and a conversation too; each later one a message alone.
    await fillTo(c, 400);
    const first = await messageRow(t, await receive());
    expect(first).toMatchObject({ state: 'stored' });
    await holdsAtTheLimit(c, async () => {
      const row = await messageRow(t, await receive());
      if (row?.state !== 'stored') expect(row?.state).toBe('staged');
      return row?.state === 'stored';
    });

    const { store } = await inboxRecords(t.tenantId);
    await holdsAtTheLimit(c, async () => {
      const queued = queueOutbound(
        t.db,
        { ...actor, requestId: newId() },
        { conversationId: first?.conversation_id as string, author: 'ai', text: 'We are here' },
        store,
      );
      return queued.then(
        () => true,
        (error: unknown) => {
          expect(isRecordsFull(error)).toBe(true);
          return false;
        },
      );
    });
  });

  it('a new sender waits until there is room for the lead, the conversation and the message', async () => {
    const schema = c.schema;
    const t = {
      tenantId: ws.tenantId,
      db: ws.db,
      schema,
      bindings: (await inboxRecords(ws.tenantId)).bindings,
    } as InboxTenant;
    const channel = await addChannel(t, 'test');
    await fillTo(c, LIMIT - 2);
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text: 'New here' }));
    await ingestStaged(jobContext(t, messageId));
    expect(await messageRow(t, messageId)).toMatchObject({ state: 'staged' });
    expect(await liveOf(c)).toBe(LIMIT - 2);
    await fillTo(c, LIMIT - 3);
    await ingestStaged(jobContext(t, messageId));
    expect(await messageRow(t, messageId)).toMatchObject({ state: 'stored' });
    expect(await liveOf(c)).toBe(LIMIT);
  });

  it('the sweep starts no message while there is no room, but one whose record is saved is finished', async () => {
    const t = {
      tenantId: ws.tenantId,
      db: ws.db,
      schema: c.schema,
      bindings: (await inboxRecords(ws.tenantId)).bindings,
    } as InboxTenant;
    const channel = await addChannel(t, 'test');
    /** Stages a message, leaves its event behind and answers how often a sweep started it since. */
    const sweptEvents = async (messageId: string) => {
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_messages set updated_at = now() - interval '1 hour'
            where tenant_id = $1::uuid and message_id = $2::uuid`,
          [tx.tenantId, messageId],
        ),
      );
      // A scheduled run: no event.
      const { event: _, ...scheduled } = jobContext(t, messageId);
      await sweepInbox({ ...scheduled, job: INBOX_SWEEP_JOB } as JobContext);
      const [found] = await t.db.read((tx) =>
        tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.outbox
            where tenant_id = $1::uuid and topic = 'inbox.message.staged'
              and payload->>'messageId' = $2`,
          [tx.tenantId, messageId],
        ),
      );
      return found?.n ?? 0;
    };

    // The run stops after the records of the message, which took the last room.
    await fillTo(c, LIMIT - 3);
    const cut = await stageInbound(t.db, channel, testMessage({ text: 'Cut off' }));
    ingestHooks.afterStep = (step) => {
      if (step === 3) throw new Error('cut off');
    };
    try {
      await expect(ingestStaged(jobContext(t, cut.messageId))).rejects.toThrow('cut off');
    } finally {
      ingestHooks.afterStep = null;
    }
    expect(await liveOf(c)).toBe(LIMIT);
    const waiting = await stageInbound(t.db, channel, testMessage({ text: 'Waits' }));

    const waits = await sweptEvents(waiting.messageId);
    expect(await sweptEvents(waiting.messageId)).toBe(waits);
    const before = await sweptEvents(cut.messageId);
    expect(await sweptEvents(cut.messageId)).toBe(before + 1);
    await ingestStaged(jobContext(t, cut.messageId));
    expect(await messageRow(t, cut.messageId)).toMatchObject({ state: 'stored' });
    expect(await liveOf(c)).toBe(LIMIT);

    await fillTo(c, LIMIT - 3);
    expect(await sweptEvents(waiting.messageId)).toBe(waits + 1);
    await ingestStaged(jobContext(t, waiting.messageId));
    expect(await messageRow(t, waiting.messageId)).toMatchObject({ state: 'stored' });
  });

  it('by a booking: by a member, and by a Calendly delivery', async () => {
    const bindings = await bindSchedule(ws.db, actor, c.schema);
    const t: ScheduleTenant = { tenantId: ws.tenantId, db: ws.db, schema: c.schema, bindings };
    await setRules(t, testRules({ maxDaysAhead: 14 }));
    // Monday 3 March 2031, 07:00 in New York.
    const now = new Date('2031-03-03T12:00:00Z');
    const settings = await readScheduleSettings(ws.db);
    const { store } = await scheduleRecords(ws.tenantId);
    const given = { store, bindings, settings, now, calendarBusy: [] };
    let day = 3;
    await holdsAtTheLimit(c, async () => {
      day += 1;
      const from = new Date(`2031-03-0${day}T05:00:00Z`);
      const [slot] = await scheduleSlots({ ...given, from, days: 1 });
      if (!slot) throw new Error('no slot is free');
      const booked = bookSlot({
        ...given,
        db: ws.db,
        actor,
        slotId: slot.id,
        customer: { name: 'Ada Lovelace', email: 'ada@example.test' },
        title: 'Intro call',
        commandId: newId(),
        source: 'manual',
      });
      const made = await booked.then(
        () => true,
        (error: unknown) => {
          expect(isRecordsFull(error)).toBe(true);
          return false;
        },
      );
      // A refused booking gives its time back.
      const [again] = await scheduleSlots({ ...given, from, days: 1 });
      expect(again?.id === slot.id).toBe(!made);
      return made;
    });

    // A booking that stopped after its record, which took the last room: the same command finishes it.
    await fillTo(c, LIMIT - 1);
    const from = new Date('2031-03-10T05:00:00Z');
    const [slot] = await scheduleSlots({ ...given, from, days: 1 });
    if (!slot) throw new Error('no slot is free');
    const input = {
      ...given,
      db: ws.db,
      actor,
      slotId: slot.id,
      customer: { name: 'Ada Lovelace', email: 'ada@example.test' },
      title: 'Intro call',
      commandId: newId(),
      source: 'manual' as const,
    };
    const stops: RecordStore = {
      ...store,
      create: async (...args) => {
        await store.create(...args);
        throw new Error('cut off');
      },
    };
    await expect(bookSlot({ ...input, store: stops })).rejects.toThrow('cut off');
    expect(await liveOf(c)).toBe(LIMIT);
    const made = await bookSlot(input);
    expect((await holdsOf(ws.tenantId)).find((h) => h.booking_id === made.id)?.state).toBe(
      'confirmed',
    );
    expect(await liveOf(c)).toBe(LIMIT);

    let hour = 10;
    await holdsAtTheLimit(c, async () => {
      hour += 1;
      const delivery = parseCalendlyDelivery(
        calendlyInviteeDelivery({
          event: 'invitee.created',
          inviteeUuid: newId(),
          eventUuid: newId(),
          start: `2031-04-01T${hour}:00:00.000000Z`,
          end: `2031-04-01T${hour}:30:00.000000Z`,
        }),
      );
      if (!delivery) throw new Error('the delivery does not parse');
      const before = await holdsOf(ws.tenantId);
      return applyCalendlyDelivery(ws.tenantId, delivery).then(
        (outcome) => {
          expect(outcome).toBe('booked');
          return true;
        },
        async (error: unknown) => {
          expect(isRecordsFull(error)).toBe(true);
          // Refused before a hold takes the time.
          expect(await holdsOf(ws.tenantId)).toEqual(before);
          return false;
        },
      );
    });
  });
});

describe('at a limit of 500 the 501st record is refused by a planned import', () => {
  let x: FireWorld;
  beforeAll(async () => {
    x = await fireWorld();
    await x.reset();
  }, 180_000);
  afterAll(() => x?.close(), 60_000);

  it('the firing ends `quota_exceeded` and starts no import', async () => {
    const { db } = x.w.ws;
    const schema = await publishedSchema(x.tenantId);
    const typeId = schema.types.find((type) => type.storage === 'json')?.id as string;
    const planned = filledOf(db, schema, typeId);
    await x.setLimits(HOLDS);
    await holdsAtTheLimit(planned, async () => {
      const s = await x.schedule(replyOf(rowsOf(newId(), 1)));
      await x.fire(s.id);
      const started = (await x.imports(s.id)).length === 1;
      if (started) await x.work();
      else expect((await x.row(s.id)).lastCode).toBe('quota_exceeded');
      return started;
    });
  }, 60_000);
});

describe('at one moment', () => {
  it('50 creates at once at 499 pass the limit by at most 49, and the next one is refused', async () => {
    // The cap on database work, which is only counted here, writes a line each time.
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await fillTo(c, LIMIT - 1);
    const api = admin();
    const at = 50;
    const sent = await Promise.all(
      Array.from({ length: at }, (_, n) =>
        api.call('records.create', { typeId: DEAL, values: dealOf(`At once ${n}`) }),
      ),
    );
    const made = sent.filter((r) => r.status === 200).length;
    expect(made).toBeGreaterThanOrEqual(1);
    expect(await liveOf(c)).toBe(LIMIT - 1 + made);
    // Each counts before those beside it have saved: one less than there are is the most.
    expect(await liveOf(c)).toBeLessThanOrEqual(LIMIT + at - 1);
    for (const r of sent) expect([200, 402, 429]).toContain(r.status);
    expect(
      (await api.call('records.create', { typeId: DEAL, values: dealOf('Next') })).status,
    ).toBe(402);
  });
});

describe('at one moment, by files', () => {
  it('four direct imports at once pass the limit by at most three, and say which rows had no room', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await fillTo(c, LIMIT - 20);
    const api = admin();
    const files = 4;
    const sent = await Promise.all(
      Array.from({ length: files }, () =>
        api.call('records.importCsv', {
          typeId: DEAL,
          mode: 'create',
          dryRun: false,
          csv: `name,stage\r\n${'At once,lead\r\n'.repeat(15)}`,
        }),
      ),
    );
    const answers = sent.map((r) => {
      expect([200, 402], JSON.stringify(r.data)).toContain(r.status);
      return r.status === 200
        ? (r.data as { created: number; failed: number; errors: { message: string }[] })
        : { created: 0, failed: 15, errors: [] };
    });
    const made = answers.reduce((sum, { created }) => sum + created, 0);
    expect(await liveOf(c)).toBe(LIMIT - 20 + made);
    expect(await liveOf(c)).toBeGreaterThanOrEqual(LIMIT);
    expect(await liveOf(c)).toBeLessThanOrEqual(LIMIT + files - 1);
    for (const { created, failed, errors } of answers) {
      expect(created + failed).toBe(15);
      for (const { message } of errors) expect(message).toBe('quota_exceeded');
    }
  });

  it('a limit that was raised a moment ago holds for the whole file', async () => {
    await fillTo(c, LIMIT - 3);
    // What the inbox and the jobs read is kept for 30 seconds, here of before.
    setRecordRoomLimits({
      get: async () => ({ limits: HOLDS }) as never,
      forget: () => {},
    } as never);
    await setLimits(ws.tenantId, { 'records.count': LIMIT + 400 });
    try {
      const api = testApp().as(ws.members.admin.session, ws.host);
      const res = await api.call('records.importCsv', {
        typeId: DEAL,
        mode: 'create',
        dryRun: false,
        csv: `name,stage\r\n${'After paying,lead\r\n'.repeat(20)}`,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({ created: 20, failed: 0 });
    } finally {
      setRecordRoomLimits(null);
      await setLimits(ws.tenantId, HOLDS);
    }
  });

  it('a file that changes records goes on in a full company; only its new rows are refused', async () => {
    await fillTo(c, LIMIT);
    const { data } = await admin().call('records.list', { typeId: DEAL, limit: 1 });
    const [row] = (data as { rows: { id: string }[] }).rows;
    const res = await admin().call('records.importCsv', {
      typeId: DEAL,
      mode: 'upsert',
      dryRun: false,
      csv: `id,name\r\n${row?.id},Changed in a full company\r\n`,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ created: 0, updated: 1, failed: 0 });
  });
});

describe('what is counted, and when', () => {
  const ask = (limits: Record<string, number>, add = 1) =>
    quotaRefusal(
      { tenantId: ws.tenantId, limits, count: liveRecordsOf(ws.tenantId) },
      'records.count',
      add,
    );

  it('never further than the limit plus one', async () => {
    await fillTo(c, 200);
    counted.calls.length = 0;
    expect(await ask({ ...HOLDS, 'records.count': 10 })).toEqual({
      key: 'records.count',
      used: 11,
      limit: 10,
    });
    expect(counted.calls).toEqual([11]);
  });

  it('nothing at a larger limit, in `observe`, without a limit, and for another quota', async () => {
    counted.calls.length = 0;
    await ask({ ...HOLDS, 'records.count': EXACT_RECORDS_MAX + 1 });
    await ask({ 'records.count': 1, 'limits.enforce': 0 });
    await ask({ 'records.count': 1 });
    await ask({ 'limits.enforce': 1 });
    await quotaRefusal(
      {
        tenantId: ws.tenantId,
        limits: { ...HOLDS, 'storage.bytes': 1 },
        count: liveRecordsOf(ws.tenantId),
      },
      'storage.bytes',
    );
    expect(counted.calls).toEqual([]);
    await ask({ ...HOLDS, 'records.count': EXACT_RECORDS_MAX });
    await ask({ 'records.count': 40, 'limits.enforce': 1 });
    expect(counted.calls).toEqual([EXACT_RECORDS_MAX + 1, 41]);
  });

  it('a request of a company that is only observed counts no record', async () => {
    const other = await crmWorkspace();
    await setLimits(other.tenantId, { 'records.count': 1 });
    const api = testApp().as(other.members.admin.session, other.host);
    counted.calls.length = 0;
    for (const name of ['First', 'Second', 'Third']) {
      const res = await api.call('records.create', { typeId: DEAL, values: dealOf(name) });
      expect(res.status).toBe(200);
    }
    expect(counted.calls).toEqual([]);
    await purgeTenant(other.tenantId);
  }, 60_000);

  it('a count that fails fails the request, and is never taken for room', async () => {
    const failing = async () => {
      throw new Error('the database is away');
    };
    const quota = { tenantId: ws.tenantId, limits: HOLDS, count: failing };
    await expect(quotaRefusal(quota, 'records.count')).rejects.toThrow('away');
  });

  it('records of a type the configuration no longer has are not among them, as in the measure', async () => {
    const before = await liveOf(c);
    const stray = { ...(c.schema.types.find((type) => type.id === DEAL) as object), id: newId() };
    await insertRawRecords(c.db, stray.id as string, [{ values: {} }], {
      types: [stray as never],
    });
    expect(await liveOf(c)).toBe(before);

    // From the moment a version with that type is published they are.
    const name = { en: 'Extra' };
    const type = object(stray.id as string, 'record_type', 'x_extra', {
      name,
      pluralName: name,
      storage: 'json',
    });
    await commitVersion(ws.db, actor, {
      source: 'upgrade',
      expectedVersion: 1,
      pins: [ws.pin],
      doc: { schemaVersion: 1, objects: [...objects, type] },
    });
    expect(await liveOf(c)).toBe(before + 1);
  });
});
