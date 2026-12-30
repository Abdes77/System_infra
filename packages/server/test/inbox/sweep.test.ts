// The schedule `inbox.sweep` (step TINBS12; docs/design/part-36.md D3, D11; QINB.14). Adapted from
// the owner's repository (`packages/pipeline/src/stuck.db.test.ts`, see THIRD_PARTY.md): the
// source's way of making work stuck (a step that never ran) and then moving the clock past the
// limit is kept, here by moving the rows' `updated_at` back instead of a clock. Its alert cases
// are not ported (this sweep raises no alerts); added: each rule of QINB.14, a half-done ingest
// finished without creating anything twice, a draft of any age never touched, a `sending` row
// resent without sending a part twice, the slice bound with `again`, another tenant untouched.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { ingestHooks, ingestStaged } from '../../src/inbox/ingest.ts';
import { registerInboxJobs } from '../../src/inbox/jobs.ts';
import { outboundHooks, queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { INBOX_SEND_JOB, runSend, sendHooks } from '../../src/inbox/send/job.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import {
  INBOX_SWEEP_JOB,
  SENDING_AFTER_SECONDS,
  SWEEP_BATCH,
  SWEEP_EVERY_SECONDS,
  sweepInbox,
} from '../../src/inbox/sweep.ts';
import {
  addChannel,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
});

const tenants: string[] = [];
let transport: MemoryTestTransport;

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
});

afterEach(() => {
  sendHooks.testTransport = null;
  sendHooks.afterSend = null;
  sendHooks.afterPart = null;
  ingestHooks.afterStep = null;
  outboundHooks.afterStep = null;
});

afterAll(async () => {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
}, 30_000);

async function fresh(): Promise<InboxTenant> {
  const t = await inboxTenant('insweep');
  tenants.push(t.tenantId);
  return t;
}

/** A crash of the process, as a test's hook makes it. */
class Crash extends Error {}

/** The job context of a scheduled run of `inbox.sweep` (no event). */
function sweepContext(t: InboxTenant): JobContext {
  const runId = newId();
  return {
    job: INBOX_SWEEP_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${runId}` },
    idempotencyKey: `${INBOX_SWEEP_JOB}:${t.tenantId}:${new Date().toISOString()}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const sweep = (t: InboxTenant) => sweepInbox(sweepContext(t));

/** The job context of a run of `inbox.send` for `messageId` with a new event. */
function sendContext(t: InboxTenant, messageId: string): JobContext {
  const eventId = newId();
  return {
    job: INBOX_SEND_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: `job.${INBOX_SEND_JOB}`,
      payload: { messageId } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_SEND_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** Moves the rows' `updated_at` back by `seconds`, as if they had waited that long. */
const age = (t: InboxTenant, ids: string[], seconds: number) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_messages set updated_at = now() - make_interval(secs => $3)
        where tenant_id = $1::uuid and message_id = any($2::uuid[])`,
      [tx.tenantId, ids, seconds],
    ),
  );

/** The outbox events of `topic` naming `messageId`. */
const eventsFor = async (t: InboxTenant, topic: string, messageId: string) =>
  (
    await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload->>'messageId' = $3`,
      [topic, messageId],
    )
  )[0]?.n ?? 0;

const STAGED = 'inbox.message.staged';
const SEND = `job.${INBOX_SEND_JOB}`;

/** The row of a message: state and `updated_at` as text (to see that nothing touched it). */
async function rowOf(t: InboxTenant, messageId: string) {
  const [row] = await rows<{ state: string; updated_at: string; payload: unknown }>(
    t,
    `select state, to_json(updated_at) #>> '{}' as updated_at, payload
       from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  return row;
}

/** A conversation of the test channel with one inbound message, written by the ingest. */
async function conversation(t: InboxTenant, channel?: StageChannel): Promise<string> {
  const ch = channel ?? (await addChannel(t, 'test'));
  const { messageId } = await stageInbound(t.db, ch, testMessage({ text: 'Hello?' }));
  await ingestStaged(jobContext(t, messageId));
  return (await messageRow(t, messageId))?.conversation_id as string;
}

const systemActor = () => ({ userId: null, staffId: null, requestId: newId() });

/** Queues a reply as the AI; `draft` makes it a draft that waits for a member. */
async function reply(
  t: InboxTenant,
  conversationId: string,
  text: string,
  draft?: { [key: string]: Json },
): Promise<string> {
  const { store } = await inboxRecords(t.tenantId);
  const queued = await queueOutbound(
    t.db,
    systemActor(),
    { conversationId, author: 'ai', text, ...(draft ? { draft } : {}) },
    store,
  );
  return queued.messageId;
}

/** Queues a reply cut off after `step` of `queueOutbound`; its message id. */
async function cutReply(t: InboxTenant, conversationId: string, step: 1 | 2): Promise<string> {
  let cutId = '';
  outboundHooks.afterStep = (at, messageId) => {
    if (at !== step) return;
    cutId = messageId;
    throw new Crash();
  };
  await expect(reply(t, conversationId, `cut after ${step}`)).rejects.toBeInstanceOf(Crash);
  outboundHooks.afterStep = null;
  return cutId;
}

/** A text the test channel (2,000 characters) sends in three parts. */
const threeParts = (tag: string) =>
  [1, 2, 3].map((p) => `${tag} part ${p}: ${'word '.repeat(300).trim()}`).join('\n\n');

describe('inbox.sweep: the schedule', () => {
  it('runs every 300 seconds on the automation queue with the feature inbox.core', () => {
    registerInboxJobs();
    expect(jobByName(INBOX_SWEEP_JOB)).toMatchObject({
      queue: 'automation',
      feature: 'inbox.core',
    });
    const schedule = registeredSchedules().find((s) => s.name === INBOX_SWEEP_JOB);
    expect(schedule?.everySeconds).toBe(SWEEP_EVERY_SECONDS);
    expect(SWEEP_EVERY_SECONDS).toBe(300);
  });
});

describe('inbox.sweep: staged inbound rows', () => {
  it('gives a staged row older than 5 minutes a new ingest event and leaves a younger one; the event stores it', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const old = (await stageInbound(t.db, channel, testMessage({ text: 'old' }))).messageId;
    const young = (await stageInbound(t.db, channel, testMessage({ text: 'young' }))).messageId;
    await age(t, [old], 301);
    await age(t, [young], 240);
    const youngBefore = await rowOf(t, young);

    expect(await sweep(t)).toBeUndefined();
    expect(await eventsFor(t, STAGED, old)).toBe(2);
    expect(await eventsFor(t, STAGED, young)).toBe(1);
    expect(await rowOf(t, young)).toEqual(youngBefore);
    // Acted on once: a second sweep at once leaves it to the event just written.
    await sweep(t);
    expect(await eventsFor(t, STAGED, old)).toBe(2);

    await ingestStaged(jobContext(t, old));
    expect((await rowOf(t, old))?.state).toBe('stored');
  });

  it('finishes a half-done ingest from its stored ids without creating anything twice', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text: 'half' }));
    ingestHooks.afterStep = (step) => {
      if (step === 3) throw new Crash();
    };
    await expect(ingestStaged(jobContext(t, messageId))).rejects.toBeInstanceOf(Crash);
    ingestHooks.afterStep = null;
    expect((await rowOf(t, messageId))?.state).toBe('staged');
    const before = {
      leads: (await recordsOf(t, 'lead')).length,
      conversations: (await recordsOf(t, 'inbox_conversation')).length,
      messages: (await recordsOf(t, 'inbox_message')).length,
    };
    expect(before).toEqual({ leads: 1, conversations: 1, messages: 1 });

    await age(t, [messageId], 600);
    await sweep(t);
    expect(await eventsFor(t, STAGED, messageId)).toBe(2);
    await ingestStaged(jobContext(t, messageId));

    expect((await rowOf(t, messageId))?.state).toBe('stored');
    expect({
      leads: (await recordsOf(t, 'lead')).length,
      conversations: (await recordsOf(t, 'inbox_conversation')).length,
      messages: (await recordsOf(t, 'inbox_message')).length,
    }).toEqual(before);
  });
});

describe('inbox.sweep: outbound rows', () => {
  it('queues a queued row older than 5 minutes whose record exists again, and leaves a younger one', async () => {
    const t = await fresh();
    const conversationId = await conversation(t);
    const lost = await cutReply(t, conversationId, 2);
    const young = await cutReply(t, conversationId, 2);
    expect((await rowOf(t, lost))?.state).toBe('queued');
    expect(await eventsFor(t, SEND, lost)).toBe(0);
    await age(t, [lost], 301);
    await age(t, [young], 200);

    await sweep(t);
    expect(await eventsFor(t, SEND, lost)).toBe(1);
    expect(await eventsFor(t, SEND, young)).toBe(0);
    expect((await rowOf(t, lost))?.state).toBe('queued');

    // The event sends it.
    await runSend(sendContext(t, lost));
    expect((await rowOf(t, lost))?.state).toBe('sent');
    expect(transport.deliveries.map((d) => d.idempotencyKey)).toEqual([`inbox.send:${lost}:0`]);
  });

  it('leaves a message the send job holds back until its job has come and gone', async () => {
    const t = await fresh();
    const ch = await addChannel(t, 'test');
    const conversationId = await conversation(t, ch);
    const id = await reply(t, conversationId, 'later');
    const before = await eventsFor(t, SEND, id);
    const channel = (status: string) =>
      inChange(t.db, (tx) =>
        tx.query(
          'update tenant.inbox_channels set status = $3 where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, ch.id, status],
        ),
      );
    await channel('paused');
    const held = (await runSend(sendContext(t, id))) as { again: { afterSeconds: number } };
    expect(held.again.afterSeconds).toBeGreaterThanOrEqual(300);
    const passes = (seconds: number) =>
      inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_messages set updated_at = updated_at - make_interval(secs => $3)
            where tenant_id = $1::uuid and message_id = $2::uuid`,
          [tx.tenantId, id, seconds],
        ),
      );
    // Five minutes later the job still waits, or runs right now.
    await passes(held.again.afterSeconds);
    await sweep(t);
    expect(await eventsFor(t, SEND, id)).toBe(before);
    // Five more, and nobody came: the message is queued again.
    await passes(301);
    await sweep(t);
    expect(await eventsFor(t, SEND, id)).toBe(before + 1);
  });

  it('deletes a queued row older than 5 minutes whose record does not exist', async () => {
    const t = await fresh();
    const conversationId = await conversation(t);
    const orphan = await cutReply(t, conversationId, 1);
    const kept = await cutReply(t, conversationId, 1);
    expect((await rowOf(t, orphan))?.state).toBe('queued');
    await age(t, [orphan], 301);

    await sweep(t);
    expect(await rowOf(t, orphan)).toBeUndefined();
    expect(await eventsFor(t, 'inbox.message.released', orphan)).toBe(1);
    expect(await eventsFor(t, SEND, orphan)).toBe(0);
    // A younger one may still get its record.
    expect((await rowOf(t, kept))?.state).toBe('queued');
  });

  it('never touches a draft, however old', async () => {
    const t = await fresh();
    const conversationId = await conversation(t);
    const draft = await reply(t, conversationId, 'We can come on Monday.', { source: 'ai' });
    const orphanDraft = newId();
    // A draft whose record is missing too: still a draft for a member to decide on.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
            command_id, payload)
         select tenant_id, $2::uuid, type_id, conversation_id, channel_id, 'out', 'draft',
                $3::uuid, '{"source":"ai"}'::jsonb
           from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $4::uuid`,
        [tx.tenantId, orphanDraft, newId(), draft],
      ),
    );
    await age(t, [draft, orphanDraft], 400 * 24 * 3600);
    const before = [await rowOf(t, draft), await rowOf(t, orphanDraft)];
    expect(before.map((r) => r?.state)).toEqual(['draft', 'draft']);

    expect(await sweep(t)).toBeUndefined();
    expect([await rowOf(t, draft), await rowOf(t, orphanDraft)]).toEqual(before);
    for (const id of [draft, orphanDraft]) {
      expect(await eventsFor(t, SEND, id)).toBe(0);
      expect(await eventsFor(t, 'inbox.message.released', id)).toBe(0);
    }
    expect(transport.attempts).toBe(0);
  });

  it('queues a sending row older than 15 minutes again; the resend sends no part twice', async () => {
    const t = await fresh();
    const conversationId = await conversation(t);
    const id = await reply(t, conversationId, threeParts('S'));
    // The run dies after part 1 went out, before its provider id was stored (the window).
    sendHooks.afterSend = (part) => {
      if (part === 1) throw new Crash();
    };
    await expect(runSend(sendContext(t, id))).rejects.toBeInstanceOf(Crash);
    sendHooks.afterSend = null;
    expect((await rowOf(t, id))?.state).toBe('sending');
    expect(transport.attempts).toBe(2);

    // 14 minutes: the claim's run may still be alive as far as the sweep knows.
    await age(t, [id], SENDING_AFTER_SECONDS - 60);
    await sweep(t);
    expect((await rowOf(t, id))?.state).toBe('sending');
    expect(await eventsFor(t, SEND, id)).toBe(1);

    await age(t, [id], SENDING_AFTER_SECONDS + 1);
    await sweep(t);
    expect((await rowOf(t, id))?.state).toBe('queued');
    expect(await eventsFor(t, SEND, id)).toBe(2);

    await runSend(sendContext(t, id));
    expect((await rowOf(t, id))?.state).toBe('sent');
    const keys = transport.deliveries.map((d) => d.idempotencyKey);
    // The transport saw the same per-part keys: part 1 again with its key (dropped as a repeat),
    // part 0 never again, each part delivered once.
    expect(keys).toEqual([0, 1, 2].map((p) => `inbox.send:${id}:${p}`));
    expect(new Set(keys).size).toBe(keys.length);
    expect(transport.attempts).toBe(4);
  });
});

describe('inbox.sweep: bounds and tenants', () => {
  it(`acts on at most ${SWEEP_BATCH} rows of a slice and answers again when more wait`, async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const count = SWEEP_BATCH + 1;
    const ids = Array.from({ length: count }, () => newId());
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
            external_id, command_id, payload, received_at, updated_at)
         select $1::uuid, m, $2::uuid, c, $3::uuid, 'in', 'staged', 'bulk-' || m::text, k,
                '{}'::jsonb, now(), now() - interval '10 minutes'
           from unnest($4::uuid[], $5::uuid[], $6::uuid[]) as u(m, c, k)`,
        [
          tx.tenantId,
          t.bindings.inbox_message.typeId,
          channel.id,
          ids,
          ids.map(() => newId()),
          ids.map(() => newId()),
        ],
      ),
    );
    const total = async () =>
      (
        await rows<{ n: number }>(
          t,
          `select count(*)::int as n from tenant.outbox
            where tenant_id = $1::uuid and topic = $2 and payload->>'messageId' = any($3::text[])`,
          [STAGED, ids],
        )
      )[0]?.n ?? 0;

    expect(await sweep(t)).toEqual({ again: { afterSeconds: 1 } });
    expect(await total()).toBe(SWEEP_BATCH);
    expect(await sweep(t)).toBeUndefined();
    expect(await total()).toBe(count);
  });

  it('queued rows of a type that is not the bound message type neither hold the slice nor make it run again', async () => {
    const t = await fresh();
    const conversationId = await conversation(t);
    const lost = await cutReply(t, conversationId, 2);
    await age(t, [lost], 301);
    const [model] = await rows<{ channel_id: string }>(
      t,
      `select channel_id from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [lost],
    );
    // More than a slice of old queued rows of a record type the tenant no longer binds.
    const foreign = Array.from({ length: SWEEP_BATCH + 1 }, () => newId());
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
            command_id, updated_at)
         select $1::uuid, m, $2::uuid, $3::uuid, $4::uuid, 'out', 'queued', k,
                now() - interval '1 hour'
           from unnest($5::uuid[], $6::uuid[]) as u(m, k)`,
        [
          tx.tenantId,
          newId(),
          conversationId,
          model?.channel_id,
          foreign,
          foreign.map(() => newId()),
        ],
      ),
    );
    const before = await rowOf(t, foreign[0] as string);

    expect(await sweep(t)).toBeUndefined();
    expect(await eventsFor(t, SEND, lost)).toBe(1);
    expect(await rowOf(t, foreign[0] as string)).toEqual(before);
    const touched = await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and payload->>'messageId' = any($2::text[])`,
      [foreign],
    );
    expect(touched[0]?.n).toBe(0);
  });

  it("never reads or changes another tenant's rows", async () => {
    const a = await fresh();
    const b = await fresh();
    const channelB = await addChannel(b, 'test');
    const staged = (await stageInbound(b.db, channelB, testMessage({ text: 'b' }))).messageId;
    const conversationB = await conversation(b, channelB);
    const queued = await cutReply(b, conversationB, 2);
    const orphan = await cutReply(b, conversationB, 1);
    await age(b, [staged, queued, orphan], 3600);
    const before = await Promise.all([staged, queued, orphan].map((id) => rowOf(b, id)));

    expect(await sweep(a)).toBeUndefined();
    expect(await Promise.all([staged, queued, orphan].map((id) => rowOf(b, id)))).toEqual(before);
    expect(await eventsFor(b, STAGED, staged)).toBe(1);
    expect(await eventsFor(b, SEND, queued)).toBe(0);
    const inA = await rows<{ n: number }>(
      a,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and payload->>'messageId' = any($2::text[])`,
      [[staged, queued, orphan]],
    );
    expect(inA[0]?.n).toBe(0);
  });
});
