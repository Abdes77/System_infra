// The send job `inbox.send` (step TINBS18; docs/design/part-36.md D10, D11; QINB.11; KPI KINB3).
// Adapted from the owner's repository (`packages/pipeline/src/send/send.db.test.ts` and
// `deliveries.db.test.ts`, see THIRD_PARTY.md): a conversation's messages leave in order, once,
// also when the event comes again; a passing failure is retried and delivered once; a lasting one
// ends `failed` with its code; a split message records every part and counts each part's statuses;
// a provider's "failed" never overtakes the run that is sending. Here the job runs on the record
// store and the queue of this platform, so added: the per-part keys `inbox.send:<id>:<part>`, a
// run cut off before and after a part's id is stored, a re-queued message (new event id), the
// claim of a run under way, the channel gates, the email thread headers over the mailbox's SMTP,
// the suppression list before any SMTP connection, and the lead moving to the top.
//
// KINB3 runs in its full form (100 replies of 3 parts, a failure forced after each part) with
// `INBOX_KPI=1`; a plain `pnpm test` (and so `pnpm verify`) runs the same case on 10 replies.
import { commitChange, type Json, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { JobContext, JobResult } from '@erp/jobs';
import { jobByName } from '@erp/jobs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setHosting } from '../../../../db/src/copy/hosting.ts';
import { addressHash } from '../../../src/email/hash.ts';
import { waitsForDatabase } from '../../../src/hosting/waits.ts';
import { sealChannelSecrets } from '../../../src/inbox/channels/secrets.ts';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import type { EmailChannelSettings } from '../../../src/inbox/email/config.ts';
import { setMailTransportForTests } from '../../../src/inbox/email/mailbox.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { registerInboxJobs } from '../../../src/inbox/jobs.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import {
  aggregateStatus,
  applyDeliveryStatus,
  nextOutboundStatus,
} from '../../../src/inbox/send/deliveries.ts';
import { SendRetryError } from '../../../src/inbox/send/failures.ts';
import {
  CLAIM_SECONDS,
  createEmailSendThrottle,
  EMAIL_MAX_SENDS_PER_HOUR,
  INBOX_MESSAGE_FAILED,
  INBOX_MESSAGE_SENT,
  INBOX_SEND_JOB,
  PAUSED_GIVE_UP_HOURS,
  PAUSED_RECHECK_SECONDS,
  runSend,
  sendHooks,
} from '../../../src/inbox/send/job.ts';
import { optionsAsText, textToHtml } from '../../../src/inbox/send/prepare.ts';
import { endUnsent } from '../../../src/inbox/send/unsent.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { sweepInbox } from '../../../src/inbox/sweep.ts';
import { CUSTOMER, IMAP_HOST, INBOX, MAIL_PASSWORD, SMTP_HOST } from '../email/fixtures.ts';
import { createFakeMailTransport, type FakeMailTransport } from '../email/mail-server.ts';
import {
  addChannel,
  emailMessage,
  fieldValue,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  removeKpiRows,
  rows,
  testMessage,
  unique,
} from '../support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.INBOX_KPI === '1';
/** KINB3: the replies of the load, each of `KPI_PARTS` parts. */
const REPLIES = FULL ? 100 : 10;
const KPI_PARTS = 3;

const tenants: string[] = [];
let transport: MemoryTestTransport;
let fake: FakeMailTransport;

beforeEach(() => {
  transport = new MemoryTestTransport();
  sendHooks.testTransport = transport;
  fake = createFakeMailTransport();
  setMailTransportForTests(fake);
});

afterEach(() => {
  sendHooks.testTransport = null;
  sendHooks.takeOver = null;
  sendHooks.afterSend = null;
  sendHooks.afterPart = null;
  setMailTransportForTests(null);
});

afterAll(async () => {
  sendHooks.testTransport = null;
  sendHooks.afterSend = null;
  sendHooks.afterPart = null;
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
  if (FULL) expect(await removeKpiRows(tenants)).toBe(0);
}, 120_000);

async function fresh(): Promise<InboxTenant> {
  const t = await inboxTenant('insend');
  tenants.push(t.tenantId);
  return t;
}

/** A conversation of the test channel with one inbound message, written by the ingest. */
async function conversation(
  t: InboxTenant,
  channel?: StageChannel,
  input: Parameters<typeof testMessage>[0] = {},
): Promise<{ conversationId: string; leadId: string; channel: StageChannel }> {
  const ch = channel ?? (await addChannel(t, 'test'));
  const { messageId } = await stageInbound(t.db, ch, testMessage({ text: 'Hello?', ...input }));
  await ingestStaged(jobContext(t, messageId));
  const row = await messageRow(t, messageId);
  const [identity] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [row?.conversation_id],
  );
  return {
    conversationId: row?.conversation_id as string,
    leadId: identity?.lead_id as string,
    channel: ch,
  };
}

const systemActor = () => ({ userId: null, staffId: null, requestId: newId() });

/** Queues a reply as the AI (the inbox's system store writes the record). */
async function reply(t: InboxTenant, conversationId: string, text: string): Promise<string> {
  const { store } = await inboxRecords(t.tenantId);
  const queued = await queueOutbound(
    t.db,
    systemActor(),
    { conversationId, author: 'ai', text },
    store,
  );
  return queued.messageId;
}

/** The job context of a run of `inbox.send` for `messageId`, as the runner builds it. */
function sendContext(
  t: InboxTenant,
  messageId: string,
  opts: { eventId?: string; attempt?: number; lastAttempt?: boolean } = {},
): JobContext {
  const eventId = opts.eventId ?? newId();
  return {
    job: INBOX_SEND_JOB,
    tenantId: t.tenantId,
    attempt: opts.attempt ?? 1,
    lastAttempt: opts.lastAttempt ?? false,
    signal: new AbortController().signal,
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

const send = (t: InboxTenant, messageId: string, opts = {}): Promise<JobResult> =>
  runSend(sendContext(t, messageId, opts));

/** The outbound row of a message. */
async function outRow(t: InboxTenant, messageId: string) {
  const [row] = await rows<{
    state: string;
    external_id: string | null;
    error_code: string | null;
    sent_at: Date | null;
    attempts: number;
    delivered_at: Date | null;
    read_at: Date | null;
  }>(
    t,
    `select state, external_id, error_code, sent_at, attempts, delivered_at, read_at
       from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid`,
    [messageId],
  );
  return row;
}

/** The stored parts of a message, in order. */
const partsOf = (t: InboxTenant, messageId: string) =>
  rows<{ part: number; external_id: string; state: string; error_code: string | null }>(
    t,
    `select part, external_id, state, error_code from tenant.inbox_message_parts
      where tenant_id = $1::uuid and message_id = $2::uuid order by part`,
    [messageId],
  );

/** The claim of a run that died runs out: its time is moved back past `CLAIM_SECONDS`. */
const expireClaim = (t: InboxTenant, messageId: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_messages set updated_at = now() - make_interval(secs => $3)
        where tenant_id = $1::uuid and message_id = $2::uuid and state = 'sending'`,
      [tx.tenantId, messageId, CLAIM_SECONDS + 1],
    ),
  );

const outboxTopics = async (t: InboxTenant, topic: string) =>
  (
    await rows<{ payload: Record<string, unknown> }>(
      t,
      'select payload from tenant.outbox where tenant_id = $1::uuid and topic = $2',
      [topic],
    )
  ).map((r) => r.payload);

/** A text the test channel (2,000 characters) sends in three parts. */
const threeParts = (tag: string) =>
  [1, 2, 3].map((p) => `${tag} part ${p}: ${'word '.repeat(300).trim()}`).join('\n\n');

/** A crash of the process, as a test's hook makes it. */
class Crash extends Error {}

describe('inbox.send: the job', () => {
  it('is registered on the interactive queue with the feature inbox.core', () => {
    registerInboxJobs();
    const job = jobByName(INBOX_SEND_JOB);
    expect(job).toMatchObject({ queue: 'interactive', feature: 'inbox.core' });
  });

  it('sends a long reply in parts, in order, with the per-part keys; stores each provider id; the row ends sent', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, threeParts('A'));
    expect((await outRow(t, id))?.state).toBe('queued');

    expect(await send(t, id)).toBeUndefined();
    const delivered = transport.deliveries.filter((d) => d.conversationId === conversationId);
    expect(delivered.map((d) => d.idempotencyKey)).toEqual(
      [0, 1, 2].map((p) => `inbox.send:${id}:${p}`),
    );
    expect(transport.textsFor(conversationId).map((x) => x.slice(0, 11))).toEqual([
      'A part 1: w',
      'A part 2: w',
      'A part 3: w',
    ]);
    expect(delivered.every((d) => d.sentByHuman === false)).toBe(true);
    const parts = await partsOf(t, id);
    expect(parts.map((p) => [p.part, p.external_id, p.state])).toEqual(
      delivered.map((d, i) => [i, d.externalMessageId, 'sent']),
    );
    const row = await outRow(t, id);
    expect(row).toMatchObject({
      state: 'sent',
      external_id: parts[0]?.external_id,
      error_code: null,
    });
    expect(row?.sent_at).not.toBeNull();
    expect(await outboxTopics(t, INBOX_MESSAGE_SENT)).toEqual([
      { messageId: id, conversationId, parts: 3 },
    ]);

    // The event again (a retry) and a new event (a re-queue): nothing is sent again.
    await send(t, id);
    await send(t, id);
    expect(transport.attempts).toBe(3);
  });

  it("moves the conversation and the lead to the latest message: records, the thread and the lead's state; the lead goes to the top", async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const first = await conversation(t, channel, { from: unique('early-'), text: 'First' });
    const second = await conversation(t, channel, { from: unique('late-'), text: 'Second' });
    const top = async () =>
      (
        await rows<{ lead_id: string }>(
          t,
          `select lead_id from tenant.inbox_lead_state where tenant_id = $1::uuid
            order by last_message_at desc limit 1`,
        )
      )[0]?.lead_id;
    expect(await top()).toBe(second.leadId);

    const id = await reply(t, first.conversationId, 'We can come on Tuesday.\nAround nine.');
    await send(t, id);
    expect(await top()).toBe(first.leadId);

    const { store } = await inboxRecords(t.tenantId);
    const conv = await store.get(t.bindings.inbox_conversation.typeId, first.conversationId);
    const lead = await store.get(t.bindings.lead.typeId, first.leadId);
    expect(fieldValue(t, 'inbox_conversation', conv ?? undefined, 'last_message_preview')).toBe(
      'We can come on Tuesday. Around nine.',
    );
    expect(fieldValue(t, 'lead', lead ?? undefined, 'last_message_preview')).toBe(
      'We can come on Tuesday. Around nine.',
    );
    expect(fieldValue(t, 'lead', lead ?? undefined, 'last_channel')).toBe('test');
    const at = fieldValue(t, 'lead', lead ?? undefined, 'last_message_at') as string;
    expect(fieldValue(t, 'inbox_conversation', conv ?? undefined, 'last_message_at')).toBe(at);
    const [thread] = await rows<{ last_outbound_at: Date; last_message_at: Date }>(
      t,
      `select last_outbound_at, last_message_at from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [first.conversationId],
    );
    expect(thread?.last_outbound_at?.toISOString()).toBe(new Date(at).toISOString());
    expect(thread?.last_message_at?.toISOString()).toBe(new Date(at).toISOString());
  });

  it("keeps a conversation's messages in order: a later one waits while an earlier one is on its way", async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const one = await reply(t, conversationId, 'one');
    const two = await reply(t, conversationId, 'two');
    expect(await send(t, two)).toEqual({ again: { afterSeconds: 2 } });
    expect((await outRow(t, two))?.state).toBe('queued');
    await send(t, one);
    await send(t, two);
    expect(transport.textsFor(conversationId)).toEqual(['one', 'two']);
  });
});

describe('inbox.send: failures', () => {
  it('a passing failure puts the row back to queued and throws, so the queue retries with the same key; delivered once', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, 'retry me');
    transport.failNext(2);
    for (const attempt of [1, 2]) {
      const error = await send(t, id, { attempt }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SendRetryError);
      expect((error as SendRetryError).code).toBe('503');
      expect(await outRow(t, id)).toMatchObject({ state: 'queued', error_code: '503' });
    }
    await send(t, id, { attempt: 3 });
    expect(transport.attempts).toBe(3);
    expect(transport.textsFor(conversationId)).toEqual(['retry me']);
    expect(await outRow(t, id)).toMatchObject({ state: 'sent', error_code: null, attempts: 3 });
  });

  it('a lasting failure ends failed with its code and the event; nothing more is sent', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, 'cannot be delivered');
    transport.failNext(1, { code: 'recipient_blocked', retryable: false, message: 'secret text' });
    await send(t, id);
    expect(await outRow(t, id)).toMatchObject({ state: 'failed', error_code: 'recipient_blocked' });
    expect(await outboxTopics(t, INBOX_MESSAGE_FAILED)).toEqual([
      { messageId: id, conversationId, code: 'recipient_blocked' },
    ]);
    await send(t, id);
    expect(transport.attempts).toBe(1);
    // A failed message does not hold the next one back.
    const next = await reply(t, conversationId, 'after it');
    await send(t, next);
    expect((await outRow(t, next))?.state).toBe('sent');
  });

  it('a passing failure on the last attempt ends failed with its code', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, 'never gets through');
    transport.failNext(1);
    await send(t, id, { attempt: 5, lastAttempt: true });
    expect(await outRow(t, id)).toMatchObject({ state: 'failed', error_code: '503' });
  });

  it('a later part that fails for good keeps the parts that went out', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, threeParts('B'));
    sendHooks.afterPart = (part) => {
      if (part === 0) transport.failNext(1, { code: 'too_many', retryable: false });
    };
    await send(t, id);
    expect(await outRow(t, id)).toMatchObject({ state: 'failed', error_code: 'too_many' });
    expect((await partsOf(t, id)).map((p) => p.part)).toEqual([0]);
  });
});

describe('inbox.send: exactly once per part', () => {
  it('a run cut off after a part was stored: a re-queued message (new event id) sends no part twice', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, threeParts('C'));
    sendHooks.afterPart = (part) => {
      if (part === 0) throw new Crash();
    };
    await expect(send(t, id)).rejects.toBeInstanceOf(Crash);
    sendHooks.afterPart = null;
    expect((await outRow(t, id))?.state).toBe('sending');
    expect((await partsOf(t, id)).length).toBe(1);

    // The claim of the dead run is young: a retry right away waits for it to run out.
    const again = (await send(t, id)) as { again: { afterSeconds: number } };
    expect(again.again.afterSeconds).toBeGreaterThan(0);
    expect(again.again.afterSeconds).toBeLessThanOrEqual(CLAIM_SECONDS);
    expect(transport.attempts).toBe(1);

    await expireClaim(t, id);
    await send(t, id, { eventId: newId() });
    expect(transport.attempts).toBe(3);
    expect(transport.deliveries.map((d) => d.idempotencyKey)).toEqual(
      [0, 1, 2].map((p) => `inbox.send:${id}:${p}`),
    );
    expect((await outRow(t, id))?.state).toBe('sent');
  });

  it('a run cut off after the channel took a part and before its id was stored sends it again with the same key, which the channel drops', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, 'only once');
    sendHooks.afterSend = () => {
      throw new Crash();
    };
    await expect(send(t, id)).rejects.toBeInstanceOf(Crash);
    sendHooks.afterSend = null;
    expect(await partsOf(t, id)).toEqual([]);
    await expireClaim(t, id);
    await send(t, id);
    expect(transport.attempts).toBe(2);
    expect(transport.deliveries).toHaveLength(1);
    expect((await partsOf(t, id))[0]?.external_id).toBe(transport.deliveries[0]?.externalMessageId);
  });

  it('a run that takes over after a move waits for the id of the part that went out in it', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, 'only once');
    const hosting = (state: 'read_only' | null) =>
      withConn('migrator', 'tenant', (c) => setHosting(c, t.tenantId, state));
    sendHooks.afterSend = () => hosting('read_only');
    try {
      const error = await send(t, id).catch((e: unknown) => e);
      expect(waitsForDatabase(error)).toBe(true);
    } finally {
      sendHooks.afterSend = null;
      await hosting(null);
    }
    // At once: the claim ran out in the move, and the id is not stored yet.
    await expireClaim(t, id);
    await send(t, id);
    expect(transport.attempts).toBe(1);
    expect((await outRow(t, id))?.state).toBe('sent');
    expect((await partsOf(t, id))[0]?.external_id).toBe(transport.deliveries[0]?.externalMessageId);
  });

  it('a part whose id cannot be stored stops the run before the next part; a last part is recorded by the finish', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, threeParts('S'));
    // The first store of a part of this message fails (the database refuses it once).
    let refused = 0;
    const failStore = (messageId: string) =>
      registerPreCommitCheck(async (change) => {
        if (change.action === 'inbox.message.part' && change.object.id === messageId && !refused) {
          refused += 1;
          throw new Error('store refused');
        }
      });
    let remove = failStore(id);
    try {
      const error = await send(t, id).catch((e: unknown) => e);
      expect((error as { code?: unknown }).code).toBe('inbox_send_part_not_stored');
    } finally {
      remove();
    }
    // Part 0 went out, its id was not stored, and part 1 was not sent.
    expect(transport.attempts).toBe(1);
    expect(await partsOf(t, id)).toEqual([]);
    expect((await outRow(t, id))?.state).toBe('sending');
    await expireClaim(t, id);
    await send(t, id);
    // Part 0 again with its key (dropped by the channel), then parts 1 and 2: each once.
    expect(transport.deliveries.map((d) => d.idempotencyKey)).toEqual(
      [0, 1, 2].map((p) => `inbox.send:${id}:${p}`),
    );
    expect(transport.attempts).toBe(4);
    expect((await outRow(t, id))?.state).toBe('sent');

    // A one-part message: the part's store fails, the finish records it.
    refused = 0;
    const single = await reply(t, conversationId, 'just one part');
    remove = failStore(single);
    try {
      await send(t, single);
    } finally {
      remove();
    }
    expect(refused).toBe(1);
    expect((await outRow(t, single))?.state).toBe('sent');
    expect((await partsOf(t, single)).map((p) => p.part)).toEqual([0]);
  });

  it(`KINB3: ${REPLIES} replies of ${KPI_PARTS} parts with a failure forced after each part: 0 parts sent twice, 0 lost`, async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const ids: string[] = [];
    // Each part: the run dies once after the channel took it (before its id is stored), and once
    // after its id is stored.
    // Sixty crashes and no move: nothing is kept that a run would have to wait for.
    sendHooks.takeOver = async () => {};
    const beforeStore = new Set<string>();
    const afterStore = new Set<string>();
    sendHooks.afterSend = (part, messageId) => {
      const key = `${messageId}:${part}`;
      if (beforeStore.has(key)) return;
      beforeStore.add(key);
      throw new Crash();
    };
    sendHooks.afterPart = (part, messageId) => {
      const key = `${messageId}:${part}`;
      if (afterStore.has(key)) return;
      afterStore.add(key);
      throw new Crash();
    };
    let runs = 0;
    for (let i = 0; i < REPLIES; i += 1) {
      const id = await reply(t, conversationId, threeParts(`R${i}`));
      ids.push(id);
      const eventId = newId();
      for (let attempt = 1; ; attempt += 1) {
        expect(attempt).toBeLessThan(20);
        runs += 1;
        // Every other run is the queue's retry of the same event, the others a re-queue.
        const ctx = sendContext(t, id, attempt % 2 ? { eventId, attempt } : { eventId: newId() });
        try {
          await runSend(ctx);
        } catch (error) {
          if (!(error instanceof Crash)) throw error;
          await expireClaim(t, id);
          continue;
        }
        if ((await outRow(t, id))?.state === 'sent') break;
      }
    }
    const total = REPLIES * KPI_PARTS;
    const keys = transport.deliveries.map((d) => d.idempotencyKey);
    const expected = ids.flatMap((id) => [0, 1, 2].map((p) => `inbox.send:${id}:${p}`));
    // 0 sent twice: every key reached the channel's deliveries once, and a part whose id was
    // stored was never handed to the channel again (one resend each, after the crash before
    // its id was stored).
    expect(new Set(keys).size).toBe(keys.length);
    expect(transport.attempts).toBe(2 * total);
    // 0 lost: every part of every reply, in order, and recorded.
    expect(keys).toEqual(expected);
    const stored = await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.inbox_message_parts
        where tenant_id = $1::uuid and message_id = any($2::uuid[]) and state = 'sent'`,
      [ids],
    );
    expect(stored[0]?.n).toBe(total);
    for (const id of ids) expect((await outRow(t, id))?.state).toBe('sent');
    console.info(
      `KINB3 ${JSON.stringify({ replies: REPLIES, parts: total, runs, attempts: transport.attempts, sentTwice: keys.length - new Set(keys).size, lost: total - new Set(keys).size })}`,
    );
  }, 600_000);
});

describe('inbox.send: dropped for an account that is not open (review R5, SHOULD B)', () => {
  /** What the runner calls for a dropped event (`dropped` of `@erp/jobs`). */
  const drop = (t: InboxTenant, messageId: string) => {
    const { job, tenantId, db, actor, event, signal } = sendContext(t, messageId);
    return endUnsent({
      job,
      tenantId,
      db,
      actor,
      ...(event ? { event } : {}),
      code: 'account_not_open',
      signal,
    });
  };
  /** A run that dies after the part `last` was stored, and the sweep that queues the row again. */
  async function diedAfter(last: number, text: string) {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, text);
    sendHooks.afterPart = (part) => {
      if (part === last) throw new Crash();
    };
    await expect(send(t, id)).rejects.toThrow(Crash);
    sendHooks.afterPart = null;
    expect((await outRow(t, id))?.state).toBe('sending');
    return { t, id, conversationId };
  }
  const sweep = async (t: InboxTenant, id: string) => {
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set updated_at = now() - interval '16 minutes'
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    await sweepInbox(jobContext(t, newId()));
    expect((await outRow(t, id))?.state).toBe('queued');
  };

  it.each([
    ['one part', 0, 'We can come tomorrow at 9.'],
    ['three parts', 2, threeParts('D')],
  ])(
    'a message of %s that went out in full before the run died ends sent',
    async (_, last, text) => {
      const { t, id, conversationId } = await diedAfter(last, text);
      await sweep(t, id);
      await drop(t, id);
      const parts = await partsOf(t, id);
      expect(parts).toHaveLength(last + 1);
      const row = await outRow(t, id);
      expect(row).toMatchObject({
        state: 'sent',
        error_code: null,
        external_id: parts[0]?.external_id,
      });
      expect(row?.sent_at).not.toBeNull();
      expect(await outboxTopics(t, INBOX_MESSAGE_SENT)).toEqual([
        { messageId: id, conversationId, parts: last + 1 },
      ]);
      expect(await outboxTopics(t, INBOX_MESSAGE_FAILED)).toEqual([]);
      const { store } = await inboxRecords(t.tenantId);
      const conv = await store.get(t.bindings.inbox_conversation.typeId, conversationId);
      expect(
        String(fieldValue(t, 'inbox_conversation', conv ?? undefined, 'last_message_preview')),
      ).toContain(text.slice(0, 10));
      // The same event again changes nothing.
      await drop(t, id);
      expect((await outRow(t, id))?.state).toBe('sent');
      expect(transport.deliveries).toHaveLength(last + 1);
    },
  );

  it('a message of which some parts went out ends failed as cut off, not as never sent; a retry sends the rest only', async () => {
    const { t, id, conversationId } = await diedAfter(0, threeParts('E'));
    await sweep(t, id);
    await drop(t, id);
    expect(await outRow(t, id)).toMatchObject({
      state: 'failed',
      error_code: 'inbox_send_cut_off',
    });
    expect(await outboxTopics(t, INBOX_MESSAGE_FAILED)).toEqual([
      { messageId: id, conversationId, code: 'inbox_send_cut_off' },
    ]);
    expect(await outboxTopics(t, INBOX_MESSAGE_SENT)).toEqual([]);
    // What `inbox.messages.retry` does to the row.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set state = 'queued', error_code = null, failed_at = null
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    await send(t, id);
    expect((await outRow(t, id))?.state).toBe('sent');
    expect(transport.deliveries.map((d) => d.idempotencyKey)).toEqual(
      [0, 1, 2].map((p) => `inbox.send:${id}:${p}`),
    );
  }, 30_000);

  it('a message no part of which went out ends failed, account_not_active', async () => {
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, 'Never sent');
    await drop(t, id);
    expect(await outRow(t, id)).toMatchObject({
      state: 'failed',
      error_code: 'account_not_active',
    });
    expect(transport.attempts).toBe(0);
  }, 30_000);

  it('a message being sent is left to its run', async () => {
    for (const last of [0, 2]) {
      const { t, id } = await diedAfter(last, threeParts('F'));
      await drop(t, id);
      expect(await outRow(t, id)).toMatchObject({ state: 'sending', error_code: null });
    }
    // Claimed, and no part out yet.
    const t = await fresh();
    const { conversationId } = await conversation(t);
    const id = await reply(t, conversationId, 'On its way');
    sendHooks.beforeWithhold = () => {
      throw new Crash();
    };
    await expect(send(t, id)).rejects.toThrow(Crash);
    sendHooks.beforeWithhold = null;
    await drop(t, id);
    expect(await outRow(t, id)).toMatchObject({ state: 'sending', error_code: null });
  }, 30_000);
});

describe('inbox.send: the gates', () => {
  it('a paused or unverified channel holds the message (back to queued), an unverified one fails it after 24 hours; a disabled one fails it', async () => {
    const t = await fresh();
    const { conversationId, channel } = await conversation(t);
    const id = await reply(t, conversationId, 'wait for me');
    const setStatus = (status: string) =>
      inChange(t.db, (tx) =>
        tx.query(
          'update tenant.inbox_channels set status = $3 where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, channel.id, status],
        ),
      );
    await setStatus('paused');
    expect(await send(t, id)).toEqual({ again: { afterSeconds: PAUSED_RECHECK_SECONDS } });
    expect((await outRow(t, id))?.state).toBe('queued');
    await setStatus('unverified');
    expect(await send(t, id)).toEqual({ again: { afterSeconds: PAUSED_RECHECK_SECONDS } });
    expect((await outRow(t, id))?.state).toBe('queued');
    const old = await reply(t, conversationId, 'too late');
    await setStatus('disabled');
    await send(t, id);
    expect(await outRow(t, id)).toMatchObject({ state: 'failed', error_code: 'channel_disabled' });
    await setStatus('unverified');
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set queued_at = now() - make_interval(hours => $3)
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, old, PAUSED_GIVE_UP_HOURS],
      ),
    );
    await send(t, old);
    expect(await outRow(t, old)).toMatchObject({
      state: 'failed',
      error_code: 'channel_unverified',
    });
    expect(transport.attempts).toBe(0);
  });
});

// ---- email ----

const SETTINGS: EmailChannelSettings = {
  imap: { host: IMAP_HOST, port: 993, username: INBOX },
  smtp: { host: SMTP_HOST, port: 587, username: INBOX },
  fromName: 'Acme Roofing',
  folder: 'INBOX',
};

/** An email channel of the tenant with its passwords sealed (design D8). */
async function addEmailChannel(t: InboxTenant): Promise<StageChannel> {
  const id = newId();
  const box = sealChannelSecrets(
    t.tenantId,
    { id, kind: 'email', externalId: INBOX, settings: SETTINGS },
    { imapPassword: MAIL_PASSWORD, smtpPassword: MAIL_PASSWORD },
  );
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, external_id, settings, secret_box, secret_names)
       values ($1::uuid, $2::uuid, 'email', 'Mailbox', $3, $4::jsonb, $5::jsonb,
               array['imapPassword', 'smtpPassword'])`,
      [tx.tenantId, id, INBOX, JSON.stringify(SETTINGS), JSON.stringify(box)],
    ),
  );
  return { id, kind: 'email' };
}

/** An email conversation: the customer's first email, ingested. */
async function emailConversation(t: InboxTenant) {
  const channel = await addEmailChannel(t);
  const inboundId = `<${unique('m')}@example.com>`;
  const thread = `mid:${inboundId}`;
  const { messageId } = await stageInbound(
    t.db,
    channel,
    emailMessage({ from: CUSTOMER, thread, subject: 'Roof leak', id: inboundId }),
  );
  await ingestStaged(jobContext(t, messageId));
  const row = await messageRow(t, messageId);
  return { channel, conversationId: row?.conversation_id as string, inboundId };
}

/** The value of a header of a raw message (unfolded). */
function header(raw: string, name: string): string | null {
  const head = raw.split(/\r?\n\r?\n/)[0]?.replace(/\r?\n[ \t]+/g, ' ') ?? '';
  for (const line of head.split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at > 0 && line.slice(0, at).toLowerCase() === name.toLowerCase()) {
      return line.slice(at + 1).trim();
    }
  }
  return null;
}

describe('inbox.send: email', () => {
  it("sends through the mailbox's SMTP in the customer's thread: In-Reply-To, References, the Message-ID stored as the external id", async () => {
    const t = await fresh();
    const { conversationId, inboundId } = await emailConversation(t);
    const id = await reply(t, conversationId, 'Hi Maria,\n\nWe can look at the roof on Tuesday.');
    await send(t, id);

    expect(fake.sent).toHaveLength(1);
    const mail = fake.sent[0];
    expect(mail?.envelope).toEqual({ from: INBOX, recipients: [CUSTOMER] });
    expect(mail?.username).toBe(INBOX);
    const raw = mail?.raw ?? '';
    expect(header(raw, 'In-Reply-To')).toBe(inboundId);
    expect(header(raw, 'References')).toBe(inboundId);
    expect(header(raw, 'Subject')).toBe('Re: Roof leak');
    expect(header(raw, 'From')).toContain(INBOX);
    expect(raw).not.toContain(MAIL_PASSWORD);
    const row = await outRow(t, id);
    expect(row?.state).toBe('sent');
    expect(row?.external_id).toBe(header(raw, 'Message-ID'));
    expect((await partsOf(t, id)).map((p) => p.external_id)).toEqual([row?.external_id]);

    // The next reply answers the same customer message: the same In-Reply-To and References
    // (our first reply is not in that message's chain), and a Message-ID of its own.
    const second = await reply(t, conversationId, 'One more thing.');
    await send(t, second);
    const next = fake.sent[1]?.raw ?? '';
    expect(header(next, 'In-Reply-To')).toBe(inboundId);
    expect(header(next, 'References')).toBe(inboundId);
    expect(header(next, 'Message-ID')).not.toBe(row?.external_id);
  });

  it('an address on the suppression list ends failed/suppressed with no SMTP connection', async () => {
    const t = await fresh();
    const { conversationId } = await emailConversation(t);
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.email_suppressions (tenant_id, address_hash, reason)
         values ($1::uuid, $2, 'bounce')`,
        [tx.tenantId, addressHash(t.tenantId, CUSTOMER)],
      ),
    );
    let connections = 0;
    const open = fake.openSmtp.bind(fake);
    fake.openSmtp = (server, credentials) => {
      connections += 1;
      return open(server, credentials);
    };
    const id = await reply(t, conversationId, 'Are you still interested?');
    await send(t, id);
    expect(await outRow(t, id)).toMatchObject({ state: 'failed', error_code: 'suppressed' });
    expect(connections).toBe(0);
    expect(fake.sent).toEqual([]);
    expect(await partsOf(t, id)).toEqual([]);
  });

  it('a refused login fails the message with a code only, never the password', async () => {
    const t = await fresh();
    const { conversationId } = await emailConversation(t);
    fake.password = 'another-password';
    const id = await reply(t, conversationId, 'Hello again');
    await send(t, id);
    const row = await outRow(t, id);
    expect(row).toMatchObject({ state: 'failed', error_code: 'auth_failed' });
    const failed = await outboxTopics(t, INBOX_MESSAGE_FAILED);
    expect(JSON.stringify(failed)).not.toContain(MAIL_PASSWORD);
  });

  it("the AI's emails wait past the mailbox's hourly limit; a member's reply is never held", async () => {
    const t = await fresh();
    const { conversationId, channel } = await emailConversation(t);
    await inChange(t.db, async (tx) => {
      for (let i = 0; i < EMAIL_MAX_SENDS_PER_HOUR; i += 1) {
        await tx.query(
          `insert into tenant.inbox_messages
             (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
              command_id, sent_at)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'out', 'sent', $6::uuid,
                   now())`,
          [tx.tenantId, newId(), t.bindings.inbox_message.typeId, newId(), channel.id, newId()],
        );
      }
    });
    const id = await reply(t, conversationId, 'One more email');
    const held = (await send(t, id)) as { again: { afterSeconds: number } };
    expect(held.again.afterSeconds).toBeGreaterThan(0);
    expect(held.again.afterSeconds).toBeLessThanOrEqual(3600);
    expect((await outRow(t, id))?.state).toBe('queued');
    expect(fake.sent).toEqual([]);
    // Its job waits for the limit: until then the sweep, which queues lost messages again five
    // minutes after `updated_at`, does not take it for one (review G, G12).
    const [row] = await rows<{ left: number }>(
      t,
      `select extract(epoch from (updated_at - now()))::int as left
         from tenant.inbox_messages where tenant_id = $1::uuid and message_id = $2::uuid`,
      [id],
    );
    expect(Math.abs(Number(row?.left) - held.again.afterSeconds)).toBeLessThan(30);
    const throttle = createEmailSendThrottle();
    expect(
      await throttle.acquire(t.db, { channelId: channel.id, messageId: newId(), author: 'member' }),
    ).toEqual({ ok: true });
    expect(
      await throttle.acquire(t.db, { channelId: channel.id, messageId: newId(), author: 'ai' }),
    ).toMatchObject({ ok: false, reason: 'hourly_limit' });
  });
});

describe('inbox.send: delivery statuses', () => {
  it('aggregateStatus is the lowest status every part reached, failed when one failed', () => {
    expect(aggregateStatus([])).toBeNull();
    expect(aggregateStatus(['read'])).toBe('read');
    expect(aggregateStatus(['read', 'delivered'])).toBe('delivered');
    expect(aggregateStatus(['delivered', 'sent'])).toBe('sent');
    expect(aggregateStatus(['read', 'failed'])).toBe('failed');
  });

  it('nextOutboundStatus only moves forward; failed never overrides delivered or read', () => {
    expect(nextOutboundStatus('sent', 'delivered')).toBe('delivered');
    expect(nextOutboundStatus('delivered', 'sent')).toBeNull();
    expect(nextOutboundStatus('sent', 'failed')).toBe('failed');
    expect(nextOutboundStatus('delivered', 'failed')).toBeNull();
    expect(nextOutboundStatus('failed', 'read')).toBeNull();
    expect(nextOutboundStatus('stored', 'read')).toBeNull();
  });

  const status = (
    t: InboxTenant,
    channelId: string,
    externalId: string,
    s: 'sent' | 'delivered' | 'read' | 'failed',
  ) =>
    inChange(t.db, (tx) =>
      applyDeliveryStatus(tx, channelId, externalId, {
        status: s,
        occurredAt: new Date(),
        error: s === 'failed' ? { code: 'provider_131026' } : null,
      }),
    );

  it('a split message is delivered and read when its last part is; a late failure never undoes a read', async () => {
    const t = await fresh();
    const { conversationId, channel } = await conversation(t);
    const id = await reply(t, conversationId, threeParts('D'));
    await send(t, id);
    const [first, , last] = (await partsOf(t, id)).map((p) => p.external_id) as string[];
    expect(await status(t, channel.id, first as string, 'delivered')).toBe('ignored');
    expect((await outRow(t, id))?.state).toBe('sent');
    expect(await status(t, channel.id, last as string, 'delivered')).toBe('applied');
    expect((await outRow(t, id))?.state).toBe('delivered');
    expect(await status(t, channel.id, last as string, 'read')).toBe('applied');
    expect((await outRow(t, id))?.state).toBe('read');
    expect(await status(t, channel.id, first as string, 'failed')).toBe('ignored');
    expect((await outRow(t, id))?.state).toBe('read');
    expect(await status(t, channel.id, 'sent-by-another-tool', 'read')).toBe('ignored');
  });

  it('never lets a provider failure overtake the run that is sending: it is kept on the part and applied by the finish', async () => {
    const t = await fresh();
    const { conversationId, channel } = await conversation(t);
    const id = await reply(t, conversationId, 'We can come Tuesday.');
    let during: string | null = null;
    sendHooks.afterPart = async () => {
      const [part] = await partsOf(t, id);
      expect(await status(t, channel.id, part?.external_id as string, 'failed')).toBe('held');
      expect(await status(t, channel.id, part?.external_id as string, 'delivered')).toBe('retry');
      during = (await outRow(t, id))?.state ?? null;
    };
    await send(t, id);
    expect(during).toBe('sending');
    expect(await outRow(t, id)).toMatchObject({ state: 'failed', error_code: 'provider_131026' });
    expect((await partsOf(t, id))[0]).toMatchObject({
      state: 'failed',
      error_code: 'provider_131026',
    });
  });

  it('a failure of a later part fails a sent message', async () => {
    const t = await fresh();
    const { conversationId, channel } = await conversation(t);
    const id = await reply(t, conversationId, threeParts('E'));
    await send(t, id);
    const parts = (await partsOf(t, id)).map((p) => p.external_id);
    expect(await status(t, channel.id, parts[0] as string, 'delivered')).toBe('ignored');
    expect(await status(t, channel.id, parts[1] as string, 'failed')).toBe('applied');
    expect(await outRow(t, id)).toMatchObject({ state: 'failed', error_code: 'provider_131026' });
  });
});

describe('inbox.send: text helpers', () => {
  it('textToHtml makes escaped paragraphs that choose their own direction', () => {
    expect(textToHtml('Hi <Maria> & co,\nline two\n\nBye')).toBe(
      '<p dir="auto">Hi &lt;Maria&gt; &amp; co,<br>line two</p>\n<p dir="auto">Bye</p>',
    );
  });

  it('optionsAsText writes the options as lines under the text', () => {
    expect(optionsAsText('Pick one:', ['Tuesday', 'Wednesday'])).toBe(
      'Pick one:\n\n• Tuesday\n• Wednesday',
    );
  });
});
