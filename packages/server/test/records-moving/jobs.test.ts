// TS10BS02: the places that catch what a record write throws hand `RecordTypeMovingError` on, on
// every attempt, so the job runs again later instead of marking a row, a step, a turn or a message
// as failed; what they did before is undone or finished by the next run.
import type { ConfigObject } from '@erp/config';
import { commitChange, getTenantDb, type Json, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { RecordTypeMovingError } from '@erp/records';
import { tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { modelHooks } from '../../src/adapters/model.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import {
  INBOX_REPLY_JOB,
  REPLY_MOVING_WAIT_SECONDS,
  runReply,
} from '../../src/inbox/ai/reply/job.ts';
import { TURN_TOOL_PROVIDERS, type TurnToolProvider } from '../../src/inbox/ai/tools/providers.ts';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { CLAIM_SECONDS, INBOX_SEND_JOB, runSend, sendHooks } from '../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { inboxText } from '../../src/inbox/text.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { RECORDS_IMPORT_JOB } from '../../src/jobs/records-import.ts';
import { WORKFLOWS_STEP_JOB } from '../../src/jobs/workflows-step.ts';
import { runtimeReader, type TenantState } from '../../src/middleware/tenant-state.ts';
import { bookSlot } from '../../src/schedule/book.ts';
import { bookOffered, offerTimes } from '../../src/schedule/booking-callers.ts';
import { applyCalendlyDelivery } from '../../src/schedule/calendly-events.ts';
import { scheduleRecords } from '../../src/schedule/records.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { testApp } from '../../src/testing.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { callTools, say } from '../inbox/ai/conversations.ts';
import { TEST_BUSINESS } from '../inbox/ai/fixtures.ts';
import {
  addChannel,
  fieldValue,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
} from '../inbox/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { holdsOf, scheduleTenant, setRules, testRules } from '../schedule/support.ts';

const moving = vi.hoisted(() => new Set<string>());
vi.mock('@erp/records', async (importOriginal) =>
  (await import('./support.ts')).movingRecords(await importOriginal(), moving),
);

beforeEach(() => {
  moving.clear();
});

/** A context of a direct run: the last attempt, on which every place gives up on an error. */
function lastAttempt(db: TenantDb, job: string, payload: Json, topic = `job.${job}`): JobContext {
  const id = newId();
  return {
    job,
    tenantId: db.tenantId,
    attempt: 5,
    lastAttempt: true,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: { id, topic, payload, createdAt: new Date() },
    idempotencyKey: `${job}:${id}`,
    commit: (change) => commitChange(db, change),
  };
}

describe('RECORD_TYPE_MOVING in a CSV import and a workflow', () => {
  const DESCRIPTION = objectOf('field', 'description', DEAL).id;
  const W = { create: newId(), update: newId() };
  const S = { create: newId(), update: newId() };
  const workflow = (id: string, key: string, step: { id: string }): ConfigObject =>
    ({
      id,
      kind: 'workflow',
      key,
      rev: 1,
      body: {
        name: { en: key },
        enabled: true,
        start: step.id,
        trigger: { kind: 'button', typeId: DEAL },
        runAs: { kind: 'trigger' },
        steps: [step],
      },
    }) as unknown as ConfigObject;
  const create = {
    id: S.create,
    type: 'createRecord',
    typeId: DEAL,
    values: { [NAME]: { formula: '"Copy of " & name' }, [STAGE]: { formula: 'stage' } },
  };
  const update = {
    id: S.update,
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: { [DESCRIPTION]: { formula: '"touched"' } },
  };
  let ws: Workspace;
  let app: ReturnType<typeof testApp>;

  beforeAll(async () => {
    ws = await crmWorkspace('standard', [
      workflow(W.create, 'x_wf_mv_create', create),
      workflow(W.update, 'x_wf_mv_update', update),
    ]);
    await grantTenantFeature(ws.tenantId, 'records.csv');
    await overrideFeatures(ws.tenantId, { 'workflows.core': true });
    app = testApp({ usage: async () => {} });
    resetJobs();
    registerServerJobs();
    setStepRuntime(runtimeReader());
  }, 60_000);
  afterAll(async () => {
    setStepRuntime(null);
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
    });
    resetJobs();
  }, 30_000);

  const call = async <T>(path: string, input: unknown): Promise<T> => {
    const res = await app.as(ws.members.admin.session, ws.host).call(path, input);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as T;
  };
  const deals = async () => {
    const page = await call<{ rows: { id: string; values: Record<string, unknown> }[] }>(
      'records.list',
      { typeId: DEAL, limit: 100 },
    );
    return page.rows;
  };
  const start = async (workflowId: string, recordId: string) => {
    const started = await startRun(
      ws.db,
      null,
      {
        workflowId,
        trigger: { kind: 'button', recordId, commandId: newId() },
        startedBy: ws.members.admin.userId,
        depth: 1,
      },
      { runtime: runtimeReader() },
    );
    if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
    return started.runId;
  };
  const query = <R extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    ws.db.read((tx) => tx.query<R>(sql, [tx.tenantId, ...params]));
  const runOf = async (runId: string) => {
    const [run] = await query<{ status: string; error_code: string | null }>(
      `select status, error_code from tenant.workflow_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    const steps = await query<{ id: string; status: string; error_code: string | null }>(
      `select id, status, error_code from tenant.workflow_step_runs
        where tenant_id = $1::uuid and run_id = $2::uuid`,
      [runId],
    );
    return { run, steps };
  };

  it('a CSV import and a workflow step hand the error on', async () => {
    const parent = await call<{ id: string }>('records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Parent', [STAGE]: 'lead' },
    });
    // What the change of the parent queued is out of the way before the type moves.
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    const { importId } = await call<{ importId: string }>('records.importStart', {
      typeId: DEAL,
      mode: 'create',
      csv: 'name,stage\r\nRow 1,lead\r\nRow 2,lead\r\n',
    });
    const runs = [await start(W.create, parent.id), await start(W.update, parent.id)];
    moving.add(DEAL);

    // Through the queue: each job is queued again, none fails.
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    const outcomes = (job: string, of = ran) =>
      of.filter((r) => r.job === job).map((r) => r.outcome);
    expect(outcomes(RECORDS_IMPORT_JOB)).toEqual(['again']);
    expect(outcomes(WORKFLOWS_STEP_JOB)).toEqual(['again', 'again']);
    // On a last attempt too.
    for (const runId of runs) {
      const step = (await runOf(runId)).steps[0] as { id: string };
      const ctx = lastAttempt(ws.db, WORKFLOWS_STEP_JOB, { runId, stepRunId: step.id });
      await expect(jobByName(WORKFLOWS_STEP_JOB)?.handler(ctx)).rejects.toBeInstanceOf(
        RecordTypeMovingError,
      );
    }
    await expect(
      jobByName(RECORDS_IMPORT_JOB)?.handler(lastAttempt(ws.db, RECORDS_IMPORT_JOB, { importId })),
    ).rejects.toBeInstanceOf(RecordTypeMovingError);

    // No row and no step is marked as failed, and nothing was written.
    const imported = () =>
      call<{ status: string; failed: number; errors: unknown[]; created: number }>(
        'records.importStatus',
        { importId },
      );
    expect(await imported()).toMatchObject({ status: 'running', failed: 0, errors: [] });
    for (const runId of runs) {
      const { run, steps } = await runOf(runId);
      expect(run).toEqual({ status: 'running', error_code: null });
      expect(steps.map((s) => s.error_code)).toEqual([null]);
      expect(steps[0]?.status).not.toBe('failed');
    }
    expect((await deals()).map((r) => r.values[NAME])).toEqual(['Parent']);

    // The type is back: the same jobs finish on their own, 5 seconds after they were refused.
    moving.clear();
    const later: Awaited<ReturnType<typeof runJobsUntilIdle>> = [];
    await vi.waitFor(
      async () => {
        later.push(...(await runJobsUntilIdle({ tenantIds: [ws.tenantId] })));
        expect(outcomes(RECORDS_IMPORT_JOB, later)).toEqual(['done']);
        expect(outcomes(WORKFLOWS_STEP_JOB, later)).toEqual(['done', 'done']);
      },
      { timeout: 15_000, interval: 250 },
    );
    expect(await imported()).toMatchObject({ status: 'done', failed: 0, errors: [], created: 2 });
    for (const runId of runs) expect((await runOf(runId)).run?.status).toBe('done');
    const after = await deals();
    expect(after.map((r) => r.values[NAME]).sort()).toEqual([
      'Copy of Parent',
      'Parent',
      'Row 1',
      'Row 2',
    ]);
    expect(after.find((r) => r.id === parent.id)?.values[DESCRIPTION]).toBe('touched');
  }, 60_000);
});

describe('RECORD_TYPE_MOVING in the inbox', () => {
  const REPLY = 'We can come by on Monday to take a look at the roof.';
  let t: InboxTenant;
  let channel: StageChannel;
  let transport: MemoryTestTransport;

  beforeAll(async () => {
    t = await inboxTenant('inmoving');
    await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply']);
    channel = await addChannel(t, 'test');
    const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
    await inChange(t.db, async (tx) => {
      await tx.query(
        `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
         on conflict (tenant_id) do update set ai = excluded.ai`,
        [tx.tenantId, JSON.stringify(ai)],
      );
      await tx.query(
        `update tenant.inbox_channels set ai_mode = 'auto'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, channel.id],
      );
    });
  }, 60_000);
  beforeEach(() => {
    transport = new MemoryTestTransport();
    sendHooks.testTransport = transport;
    inboxModelHooks.writeUsage = async () => {};
    inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
    replyHooks.now = () => new Date(Date.now() + 6_000);
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: REPLY }],
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    });
  });
  afterEach(() => {
    modelHooks.languageModel = null;
    sendHooks.testTransport = null;
    replyHooks.now = () => new Date();
  });
  afterAll(async () => {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
    );
  });

  const conversation = async (text: string) => {
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text }));
    await ingestStaged(jobContext(t, messageId));
    return (await messageRow(t, messageId))?.conversation_id as string;
  };
  const outOf = (conversationId: string) =>
    rows<{ message_id: string; state: string }>(
      t,
      `select message_id, state from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
      [conversationId],
    );
  const threadOf = async (conversationId: string) =>
    (
      await rows(
        t,
        `select handled_through_seq as handled, reply_lease_until as lease,
                ai_paused_until as paused
           from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [conversationId],
      )
    )[0];
  const bodyOf = async (messageId: string | undefined) =>
    fieldValue(
      t,
      'inbox_message',
      (await recordsOf(t, 'inbox_message')).find((r) => r.id === messageId),
      'body',
    );

  it('an inbound message stays staged and is stored by the next run', async () => {
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text: 'Hi there' }));
    // The type of the first record the ingest writes, then of the last one it creates.
    for (const key of ['lead', 'inbox_message'] as const) {
      moving.clear();
      moving.add(t.bindings[key].typeId);
      const ctx = { ...jobContext(t, messageId), attempt: 5, lastAttempt: true };
      await expect(ingestStaged(ctx)).rejects.toBeInstanceOf(RecordTypeMovingError);
      expect((await messageRow(t, messageId))?.state).toBe('staged');
    }
    moving.clear();
    await ingestStaged(jobContext(t, messageId));
    expect((await messageRow(t, messageId))?.state).toBe('stored');
    expect(await bodyOf(messageId)).toBe('Hi there');
  });

  it('a reply is not recorded as failed nor handed over, and goes out with the next run', async () => {
    const conversationId = await conversation('Do you fix roofs?');
    const event = { conversationId };
    moving.add(t.bindings.inbox_message.typeId);
    // Each run costs a model call before the store refuses, so the turn waits longer than the 5
    // seconds of the error: a type that moves for minutes must not use up the daily AI limit.
    expect(REPLY_MOVING_WAIT_SECONDS).toBe(60);
    for (let run = 1; run <= 2; run++) {
      expect(await runReply(lastAttempt(t.db, INBOX_REPLY_JOB, event))).toEqual({
        again: { afterSeconds: REPLY_MOVING_WAIT_SECONDS },
      });
      expect((modelHooks.languageModel as MockLanguageModelV4).doGenerateCalls).toHaveLength(run);
    }
    // Nobody answered yet: no message, no hold of the lead, the lease given back.
    expect(await outOf(conversationId)).toEqual([]);
    expect(await threadOf(conversationId)).toEqual({ handled: 0, lease: null, paused: null });
    moving.clear();
    await runReply(lastAttempt(t.db, INBOX_REPLY_JOB, event));
    const [sent] = await outOf(conversationId);
    expect(await bodyOf(sent?.message_id)).toContain(REPLY);
    expect(await threadOf(conversationId)).toEqual({ handled: 1, lease: null, paused: null });
  });

  it('a turn whose tool writes a record of a moving type waits as long, and is no failure', async () => {
    const conversationId = await conversation('Can you note that down?');
    const typeId = t.bindings.inbox_conversation.typeId;
    // As the booking tools do: what the tool did not expect goes into the turn's failures.
    const provider: TurnToolProvider = {
      name: 'moving-test',
      tools: async (turn) => ({
        note_down: tool({
          description: 'Notes it down.',
          inputSchema: z.object({}),
          execute: async () => {
            const { store } = await inboxRecords(turn.tenantId);
            await store
              .update(typeId, turn.conversationId, { expectedVersion: 1, values: {} })
              .catch((error: unknown) => {
                turn.failures.push(error);
              });
            return 'status: applied';
          },
        }),
      }),
    };
    let calls = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () =>
        calls++ % 2 === 0 ? callTools({ name: 'note_down', input: {} }) : say(REPLY),
    });
    const providers = TURN_TOOL_PROVIDERS as TurnToolProvider[];
    providers.push(provider);
    try {
      moving.add(typeId);
      expect(await runReply(lastAttempt(t.db, INBOX_REPLY_JOB, { conversationId }))).toEqual({
        again: { afterSeconds: REPLY_MOVING_WAIT_SECONDS },
      });
    } finally {
      providers.splice(providers.indexOf(provider), 1);
    }
    expect(calls).toBe(2);
    // No reply, no handover on the last attempt, the lease given back.
    expect(await outOf(conversationId)).toEqual([]);
    expect(await threadOf(conversationId)).toEqual({ handled: 0, lease: null, paused: null });
  });

  it('the one answer to a stop word is given by the next run, once', async () => {
    const conversationId = await conversation('STOP');
    const [event] = await rows<{ payload: Json }>(
      t,
      `select payload from tenant.outbox where tenant_id = $1::uuid
         and topic = 'job.inbox.reply' and payload->>'conversationId' = $2`,
      [conversationId],
    );
    const answer = () => runReply(lastAttempt(t.db, INBOX_REPLY_JOB, event?.payload as Json));
    moving.add(t.bindings.inbox_message.typeId);
    await expect(answer()).rejects.toBeInstanceOf(RecordTypeMovingError);
    expect(await outOf(conversationId)).toEqual([]);
    moving.clear();
    await answer();
    await answer();
    const out = await outOf(conversationId);
    expect(out).toHaveLength(1);
    expect(await bodyOf(out[0]?.message_id)).toBe(inboxText('ai.optOut.confirmed'));
  });

  it('a sent message leaves once, and its conversation gets it when the type is back', async () => {
    const conversationId = await conversation('When can you come?');
    const { store } = await inboxRecords(t.tenantId);
    const { messageId } = await queueOutbound(
      t.db,
      { userId: null, staffId: null, requestId: newId() },
      { conversationId, author: 'system', text: 'Tomorrow at nine.' },
      store,
    );
    const send = () => runSend(lastAttempt(t.db, INBOX_SEND_JOB, { messageId }));
    const preview = async () =>
      fieldValue(
        t,
        'inbox_conversation',
        (await recordsOf(t, 'inbox_conversation')).find((r) => r.id === conversationId),
        'last_message_preview',
      );
    moving.add(t.bindings.inbox_conversation.typeId);
    await expect(send()).rejects.toBeInstanceOf(RecordTypeMovingError);
    expect(transport.textsFor(conversationId)).toEqual(['Tomorrow at nine.']);
    // The next run waits for the claim of the first, it does not turn round at once.
    const waits = (await send()) as { again: { afterSeconds: number } };
    expect(waits.again.afterSeconds).toBeGreaterThan(CLAIM_SECONDS - 60);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set updated_at = now() - make_interval(secs => $3)
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, messageId, CLAIM_SECONDS + 1],
      ),
    );
    moving.clear();
    await send();
    expect(transport.textsFor(conversationId)).toEqual(['Tomorrow at nine.']);
    expect((await messageRow(t, messageId))?.state).toBe('sent');
    expect(await preview()).toBe('Tomorrow at nine.');
  });
});

describe('RECORD_TYPE_MOVING in the schedule', () => {
  it('a booking keeps its hold and is finished by the same command; so is a Calendly delivery', async () => {
    const t = await scheduleTenant('schmoving');
    const now = new Date('2031-03-03T12:00:00Z');
    await setRules(t, testRules({ maxDaysAhead: 14 }));
    const { store, bindings } = await scheduleRecords(t.tenantId);
    const typeId = bindings.schedule_booking.typeId;
    const settings = await readScheduleSettings(t.db);
    const [slot] = await scheduleSlots({
      store,
      bindings,
      settings,
      now,
      calendarBusy: [],
      from: now,
      days: 1,
    });
    const commandId = newId();
    const book = () =>
      bookSlot({
        db: getTenantDb(t.tenantId),
        store,
        bindings,
        settings,
        actor: { userId: null, staffId: null, requestId: 'schedule' },
        now,
        calendarBusy: [],
        slotId: slot?.id as string,
        customer: { name: 'Ada', email: 'ada@example.test' },
        title: 'Intro call',
        commandId,
        source: 'manual',
      });
    moving.add(typeId);
    await expect(book()).rejects.toBeInstanceOf(RecordTypeMovingError);
    expect((await holdsOf(t.tenantId)).map((h) => h.state)).toEqual(['held']);
    moving.clear();
    const booked = await book();
    const holds = await holdsOf(t.tenantId);
    expect(holds.map((h) => [h.booking_id, h.state])).toEqual([[booked.id, 'confirmed']]);

    const deliver = () =>
      applyCalendlyDelivery(t.tenantId, {
        kind: 'invitee',
        event: 'invitee.created',
        invitee: {
          uri: 'https://api.calendly.test/invitees/1',
          name: 'Grace',
          scheduled_event: {
            uri: 'https://api.calendly.test/events/1',
            start_time: '2031-03-05T16:00:00.000000Z',
            end_time: '2031-03-05T16:30:00.000000Z',
          },
        },
      });
    moving.add(typeId);
    await expect(deliver()).rejects.toBeInstanceOf(RecordTypeMovingError);
    moving.clear();
    expect(await deliver()).toBe('finished');
    expect(await holdsOf(t.tenantId)).toHaveLength(2);
  }, 30_000);

  it('a booking for a caller gives its hold back, so the next try books the same time', async () => {
    const t = await scheduleTenant('schmovingc');
    const now = new Date('2031-03-03T12:00:00Z');
    await setRules(t, testRules({ maxDaysAhead: 14 }));
    const { bindings } = await scheduleRecords(t.tenantId);
    const caller = {
      kind: 'inbox_lead' as const,
      db: getTenantDb(t.tenantId),
      features: ['schedule.core'],
      leadId: newId(),
      conversationId: newId(),
    };
    const offered = await offerTimes(caller, { count: 1 }, now);
    if (offered.status !== 'offered') throw new Error(`refused: ${offered.code}`);
    const slotId = offered.slots[0]?.id as string;
    // Each try makes a command of its own, as the assistant's tool does.
    const book = () =>
      bookOffered(caller, { slotId, customer: { name: 'Ada' }, title: 'Call' }, now);
    moving.add(bindings.schedule_booking.typeId);
    await expect(book()).rejects.toBeInstanceOf(RecordTypeMovingError);
    expect((await holdsOf(t.tenantId)).map((h) => h.state)).toEqual(['cancelled']);
    moving.clear();
    expect(await book()).toMatchObject({ status: 'booked', repeated: false });
    expect((await holdsOf(t.tenantId)).map((h) => h.state).sort()).toEqual([
      'cancelled',
      'confirmed',
    ]);
  }, 30_000);
});
