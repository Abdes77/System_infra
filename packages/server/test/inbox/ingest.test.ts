// Staging and the job `inbox.ingest` (step TINBS07; docs/design/part-36.md D3, 11, 13 L2-L3;
// QINB.10, QINB.92, QINB.93). Adapted from the owner's repository
// (`packages/pipeline/src/ingest/ingest.db.test.ts`, see THIRD_PARTY.md): a message is stored once
// however often it is delivered or its job runs, also when deliveries race; one lead and one open
// conversation per customer, with the customer's details filled. Here the records are those of
// the bound CRM types, written by the job through the inbox's system store: a run cut off after
// step 2, 3 or 4 is finished by the retry of the same event; parallel ingests of one new person
// on two channels make one lead and, per channel, one conversation; a blocked identity's message
// is skipped; a closed conversation is never reopened; email threads; lead resolution by keys;
// unread count and the lead's fields after three messages; a stale binding leaves the row staged.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { ValidationError } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { INBOX_INGEST_JOB, ingestHooks, ingestStaged } from '../../src/inbox/ingest.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { inboxText } from '../../src/inbox/text.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  addChannel,
  emailMessage,
  fieldValue,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  recordsOf,
  rows,
  testMessage,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

/** The lead field `status` of the CRM template, which the inbox does not bind. */
const LEAD_STATUS = '0190f200-0000-7000-8000-000000036315';

const tenants: string[] = [];

async function fresh(): Promise<InboxTenant> {
  const t = await inboxTenant();
  tenants.push(t.tenantId);
  return t;
}

const ingestRuns = (ran: RanJob[]) =>
  ran.filter((r) => r.job === INBOX_INGEST_JOB).map((r) => r.outcome);
const run = async (t: InboxTenant) =>
  ingestRuns(await runJobsUntilIdle({ tenantIds: [t.tenantId] }));
const stage = async (t: InboxTenant, channel: StageChannel, message: NormalizedInbound) =>
  (await stageInbound(t.db, channel, message)).messageId;

/** The events of `topic` in the tenant's outbox, oldest first. */
const eventsOf = (t: InboxTenant, topic: string) =>
  rows<{ payload: Record<string, unknown> }>(
    t,
    `select payload from tenant.outbox where tenant_id = $1::uuid and topic = $2
      order by created_at, id`,
    [topic],
  );

const leadState = async (t: InboxTenant, leadId: unknown) =>
  (
    await rows<{ unread_count: number; last_inbound_at: string; last_message_at: string }>(
      t,
      `select unread_count, to_json(last_inbound_at) #>> '{}' as last_inbound_at,
              to_json(last_message_at) #>> '{}' as last_message_at
         from tenant.inbox_lead_state where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [leadId],
    )
  )[0];

const sameInstant = (a: unknown, b: string) => Date.parse(String(a)) === Date.parse(b);

beforeAll(() => {
  resetJobs();
  registerServerJobs();
});

afterEach(() => {
  ingestHooks.afterStep = null;
});

afterAll(async () => {
  ingestHooks.afterStep = null;
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
  resetJobs();
}, 30_000);

describe('stageInbound', () => {
  it('writes the staging row and its event once; a repeat of the provider id, also at the same moment, stages nothing and returns the first id', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const message = testMessage({ id: 'provider-msg-1', text: 'My roof leaks' });
    const first = await stageInbound(t.db, channel, message);
    const again = await stageInbound(t.db, channel, message);
    const parallel = await Promise.all(
      [1, 2, 3, 4].map(() => stageInbound(t.db, channel, message)),
    );
    expect(first.duplicate).toBe(false);
    expect(again).toEqual({ messageId: first.messageId, duplicate: true });
    for (const p of parallel) expect(p).toEqual({ messageId: first.messageId, duplicate: true });

    const row = await messageRow(t, first.messageId);
    expect(row).toMatchObject({
      state: 'staged',
      conversation_command_id: null,
      type_id: t.bindings.inbox_message.typeId,
      payload: message,
    });
    expect(row?.command_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row?.command_id).not.toBe(first.messageId);
    const staged = await rows(
      t,
      `select message_id from tenant.inbox_messages where tenant_id = $1::uuid and external_id = $2`,
      ['provider-msg-1'],
    );
    expect(staged).toHaveLength(1);
    expect(await eventsOf(t, 'inbox.message.staged')).toEqual([
      { payload: { messageId: first.messageId } },
    ]);
    // The same provider id on another channel is another message.
    const other = await stageInbound(t.db, await addChannel(t, 'test'), message);
    expect(other.duplicate).toBe(false);
  });

  it('refuses a message of another channel kind and a channel of no row', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    await expect(
      stageInbound(t.db, channel, emailMessage({ from: 'a@example.test', thread: null })),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      stageInbound(t.db, { id: newId(), kind: 'test' }, testMessage()),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('inbox.ingest', () => {
  it('writes the lead, the conversation and the message once with their staged ids; a second run of the same event writes nothing', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const messageId = await stage(
      t,
      channel,
      testMessage({
        from: 'visitor-a',
        name: 'Alex',
        email: 'Alex@Example.test',
        phone: '+1 512 555 0100',
        text: 'My roof\nleaks',
      }),
    );
    const staged = await messageRow(t, messageId);
    expect(await run(t)).toEqual(['done']);

    const [lead] = await recordsOf(t, 'lead');
    const [conversation] = await recordsOf(t, 'inbox_conversation');
    const [message] = await recordsOf(t, 'inbox_message');
    expect(await recordsOf(t, 'lead')).toHaveLength(1);
    expect(await recordsOf(t, 'inbox_conversation')).toHaveLength(1);
    expect(await recordsOf(t, 'inbox_message')).toHaveLength(1);
    expect(message?.id).toBe(messageId);
    expect(fieldValue(t, 'lead', lead, 'name')).toBe('Alex');
    expect(fieldValue(t, 'lead', lead, 'email')).toBe('alex@example.test');
    expect(fieldValue(t, 'lead', lead, 'phone')).toBe('+15125550100');
    expect(fieldValue(t, 'lead', lead, 'channels')).toEqual(['test']);
    expect(fieldValue(t, 'lead', lead, 'last_channel')).toBe('test');
    expect(fieldValue(t, 'lead', lead, 'last_message_preview')).toBe('My roof leaks');
    // The template's default: the ingest does not know the field `status` (TINB4S01, QINB.60).
    expect(lead?.values[LEAD_STATUS]).toBe('new');
    expect(fieldValue(t, 'inbox_conversation', conversation, 'lead')).toBe(lead?.id);
    expect(fieldValue(t, 'inbox_conversation', conversation, 'subject')).toBe('My roof leaks');
    expect(fieldValue(t, 'inbox_conversation', conversation, 'status')).toBe('open');
    expect(fieldValue(t, 'inbox_conversation', conversation, 'channel')).toBe('test');
    expect(fieldValue(t, 'inbox_conversation', conversation, 'customer_name')).toBe('Alex');
    expect(fieldValue(t, 'inbox_conversation', conversation, 'customer_email')).toBe(
      'alex@example.test',
    );
    expect(fieldValue(t, 'inbox_conversation', conversation, 'customer_phone')).toBe(
      '+15125550100',
    );
    expect(fieldValue(t, 'inbox_message', message, 'conversation')).toBe(conversation?.id);
    expect(fieldValue(t, 'inbox_message', message, 'body')).toBe('My roof\nleaks');
    expect(fieldValue(t, 'inbox_message', message, 'direction')).toBe('in');
    expect(fieldValue(t, 'inbox_message', message, 'author')).toBe('customer');

    // The staged ids: the conversation is the staged placeholder, every create its own command.
    const row = await messageRow(t, messageId);
    expect(row).toMatchObject({ state: 'stored', payload: null });
    expect(row?.conversation_id).toBe(conversation?.id);
    expect(row?.conversation_id).toBe(staged?.conversation_id);
    const commands = await rows<{ command_id: string; record_id: string }>(
      t,
      `select command_id, record_id from tenant.record_versions
        where tenant_id = $1::uuid and action = 'create' and record_id = any($2::uuid[])`,
      [[lead?.id, conversation?.id, messageId]],
    );
    expect(commands).toHaveLength(3);
    expect(new Set(commands.map((c) => c.command_id)).size).toBe(3);
    expect(commands.find((c) => c.record_id === messageId)?.command_id).toBe(staged?.command_id);
    expect(commands.find((c) => c.record_id === conversation?.id)?.command_id).toBe(
      row?.conversation_command_id,
    );
    expect(await eventsOf(t, 'inbox.message.stored')).toEqual([
      {
        payload: {
          conversationId: conversation?.id,
          messageId,
          direction: 'in',
          author: 'customer',
        },
      },
    ]);

    // The job run twice for one event, and the queue run again: nothing more is written.
    await ingestStaged(jobContext(t, messageId));
    expect(await run(t)).toEqual([]);
    expect(await recordsOf(t, 'inbox_message')).toHaveLength(1);
    expect(await recordsOf(t, 'inbox_conversation')).toHaveLength(1);
    expect((await leadState(t, lead?.id))?.unread_count).toBe(1);
  }, 60_000);

  for (const step of [2, 3, 4] as const) {
    it(`a run cut off after step ${step} is finished by the retry of the same event, without a second record`, async () => {
      const t = await fresh();
      const channel = await addChannel(t, 'test');
      const messageId = await stage(t, channel, testMessage({ email: 'cut@example.test' }));
      let cuts = 0;
      ingestHooks.afterStep = (at, id) => {
        if (at === step && id === messageId && cuts++ === 0) throw new Error('cut off');
      };
      expect(await run(t)).toEqual(['failed', 'done']);
      expect(cuts).toBe(2);
      expect(await recordsOf(t, 'lead')).toHaveLength(1);
      expect(await recordsOf(t, 'inbox_conversation')).toHaveLength(1);
      expect(await recordsOf(t, 'inbox_message')).toHaveLength(1);
      expect(await messageRow(t, messageId)).toMatchObject({ state: 'stored', payload: null });
      const [lead] = await recordsOf(t, 'lead');
      expect((await leadState(t, lead?.id))?.unread_count).toBe(1);
      const threads = await rows<{ message_seq: number }>(
        t,
        'select message_seq from tenant.inbox_threads where tenant_id = $1::uuid',
      );
      expect(threads).toEqual([{ message_seq: 1 }]);
      expect(await eventsOf(t, 'inbox.message.stored')).toHaveLength(1);
    }, 60_000);
  }

  it("a retry of a message in an email thread another sender started keeps the message's own lead", async () => {
    const t = await fresh();
    const email = await addChannel(t, 'email');
    await stage(t, email, emailMessage({ from: 'first@example.test', thread: 'shared' }));
    expect(await run(t)).toEqual(['done']);
    const [firstLead] = await recordsOf(t, 'lead');
    const second = await stage(
      t,
      email,
      emailMessage({ from: 'second@example.test', name: 'Second', thread: 'shared' }),
    );
    let cuts = 0;
    ingestHooks.afterStep = (at, id) => {
      if (at === 2 && id === second && cuts++ === 0) throw new Error('cut off');
    };
    expect(await run(t)).toEqual(['failed', 'done']);

    // As a run that was never cut off: the message joins the thread's conversation, and the
    // second sender's own lead is made and counts the message.
    expect(await recordsOf(t, 'inbox_conversation')).toHaveLength(1);
    const leads = await recordsOf(t, 'lead');
    expect(leads).toHaveLength(2);
    const secondLead = leads.find((l) => l.id !== firstLead?.id);
    expect(fieldValue(t, 'lead', secondLead, 'email')).toBe('second@example.test');
    expect((await leadState(t, secondLead?.id))?.unread_count).toBe(1);
    expect((await leadState(t, firstLead?.id))?.unread_count).toBe(1);
  }, 60_000);

  it('two events of one new person on two channels, run in parallel, give one lead and, on one channel, one conversation', async () => {
    for (let round = 0; round < 3; round++) {
      const t = await fresh();
      const test = await addChannel(t, 'test');
      const email = await addChannel(t, 'email');
      const ids = [
        await stage(t, test, testMessage({ from: 'v-1', email: 'Sam@example.test', text: 'one' })),
        await stage(t, email, emailMessage({ from: 'sam@example.test', thread: 'mid:<t1>' })),
        await stage(t, test, testMessage({ from: 'v-1', email: 'sam@example.test', text: 'two' })),
      ];
      // None waits for an earlier one here: the locks alone keep them apart.
      await Promise.all(ids.map((id) => ingestStaged(jobContext(t, id), { turnWaitMs: 0 })));

      const leads = await recordsOf(t, 'lead');
      expect(leads).toHaveLength(1);
      const conversations = await recordsOf(t, 'inbox_conversation');
      const byChannel = (kind: string) =>
        conversations.filter((c) => fieldValue(t, 'inbox_conversation', c, 'channel') === kind);
      expect(byChannel('test')).toHaveLength(1);
      expect(byChannel('email')).toHaveLength(1);
      for (const c of conversations) {
        expect(fieldValue(t, 'inbox_conversation', c, 'lead')).toBe(leads[0]?.id);
      }
      expect(await recordsOf(t, 'inbox_message')).toHaveLength(3);
      expect(fieldValue(t, 'lead', leads[0], 'channels')).toEqual(['email', 'test']);
      expect((await leadState(t, leads[0]?.id))?.unread_count).toBe(3);
      for (const id of ids) expect((await messageRow(t, id))?.state).toBe('stored');
    }
  }, 120_000);

  it("a blocked identity's message is skipped: no record, payload cleared", async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    await stage(t, channel, testMessage({ from: 'spammer' }));
    expect(await run(t)).toEqual(['done']);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_identities set blocked = true
          where tenant_id = $1::uuid and external_id = 'spammer'`,
        [tx.tenantId],
      ),
    );
    const second = await stage(t, channel, testMessage({ from: 'spammer', text: 'again' }));
    expect(await run(t)).toEqual(['done']);
    expect(await messageRow(t, second)).toMatchObject({ state: 'skipped', payload: null });
    expect(await recordsOf(t, 'inbox_message')).toHaveLength(1);
    expect(await eventsOf(t, 'inbox.message.skipped')).toEqual([
      { payload: { messageId: second } },
    ]);
  }, 60_000);

  it('a closed conversation is never reopened: the next message starts a new one of the same lead', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    await stage(t, channel, testMessage({ from: 'v-closed', text: 'first' }));
    expect(await run(t)).toEqual(['done']);
    const [old] = await recordsOf(t, 'inbox_conversation');
    const { store, bindings } = await inboxRecords(t.tenantId);
    await store.update(bindings.inbox_conversation.typeId, old?.id as string, {
      expectedVersion: old?.version as number,
      values: { [bindings.inbox_conversation.fields.status]: 'closed' },
    });
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set state = 'closed'
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, old?.id],
      ),
    );
    const second = await stage(t, channel, testMessage({ from: 'v-closed', text: 'second' }));
    expect(await run(t)).toEqual(['done']);

    const conversations = await recordsOf(t, 'inbox_conversation');
    expect(conversations).toHaveLength(2);
    const fresh2 = conversations.find((c) => c.id !== old?.id);
    const before = conversations.find((c) => c.id === old?.id);
    expect(fieldValue(t, 'inbox_conversation', before, 'status')).toBe('closed');
    expect(fieldValue(t, 'inbox_conversation', fresh2, 'status')).toBe('open');
    expect(fieldValue(t, 'inbox_conversation', fresh2, 'lead')).toBe(
      fieldValue(t, 'inbox_conversation', before, 'lead'),
    );
    expect((await messageRow(t, second))?.conversation_id).toBe(fresh2?.id);
    const states = await rows<{ conversation_id: string; state: string }>(
      t,
      'select conversation_id, state from tenant.inbox_threads where tenant_id = $1::uuid',
    );
    expect(states.find((s) => s.conversation_id === old?.id)?.state).toBe('closed');
  }, 60_000);

  it('email threading: one conversation per thread of one sender, the email subject as its subject; a closed thread starts a new conversation', async () => {
    const t = await fresh();
    const email = await addChannel(t, 'email');
    const from = 'Kim@Example.test';
    const e1 = await stage(
      t,
      email,
      emailMessage({ from, name: 'Kim', thread: 'T1', subject: 'Roof' }),
    );
    const e2 = await stage(t, email, emailMessage({ from, thread: 'T1', subject: 'Re: Roof' }));
    const e3 = await stage(t, email, emailMessage({ from, thread: 'T2', subject: 'Invoice' }));
    expect(await run(t)).toEqual(['done', 'done', 'done']);
    const conversations = await recordsOf(t, 'inbox_conversation');
    expect(conversations).toHaveLength(2);
    const c1 = (await messageRow(t, e1))?.conversation_id;
    expect((await messageRow(t, e2))?.conversation_id).toBe(c1);
    const c3 = (await messageRow(t, e3))?.conversation_id;
    expect(c3).not.toBe(c1);
    const subject = (id: unknown) =>
      fieldValue(
        t,
        'inbox_conversation',
        conversations.find((c) => c.id === id),
        'subject',
      );
    expect(subject(c1)).toBe('Roof');
    expect(subject(c3)).toBe('Invoice');
    expect(await recordsOf(t, 'lead')).toHaveLength(1);
    const messages = await recordsOf(t, 'inbox_message');
    expect(
      fieldValue(
        t,
        'inbox_message',
        messages.find((m) => m.id === e2),
        'email_subject',
      ),
    ).toBe('Re: Roof');

    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set state = 'closed'
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, c1],
      ),
    );
    const e4 = await stage(t, email, emailMessage({ from, thread: 'T1', subject: 'Re: Roof' }));
    const e5 = await stage(t, email, emailMessage({ from, thread: 'T1', subject: 'Re: Roof' }));
    expect(await run(t)).toEqual(['done', 'done']);
    const c4 = (await messageRow(t, e4))?.conversation_id;
    expect(c4).not.toBe(c1);
    expect(c4).not.toBe(c3);
    expect((await messageRow(t, e5))?.conversation_id).toBe(c4);
    expect(await recordsOf(t, 'inbox_conversation')).toHaveLength(3);
  }, 60_000);

  it('a second email of a thread whose run is ahead of the first one waits for it: the first names the conversation', async () => {
    const t = await fresh();
    const email = await addChannel(t, 'email');
    const from = 'kim@example.test';
    const e1 = await stage(t, email, emailMessage({ from, thread: 'T1', subject: 'Roof' }));
    const e2 = await stage(t, email, emailMessage({ from, thread: 'T1', subject: 'Re: Roof' }));
    const second = ingestStaged(jobContext(t, e2), { turnWaitMs: 30_000 });
    // The worker has two runs of a tenant at once; this one is well behind the other.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await ingestStaged(jobContext(t, e1));
    await second;
    const [conversation, ...more] = await recordsOf(t, 'inbox_conversation');
    expect(more).toEqual([]);
    expect(fieldValue(t, 'inbox_conversation', conversation, 'subject')).toBe('Roof');
    const placed = await rows<{ message_id: string }>(
      t,
      'select message_id from tenant.inbox_messages where tenant_id = $1::uuid order by seq',
    );
    expect(placed.map((m) => m.message_id)).toEqual([e1, e2]);
  }, 60_000);

  it('a message does not wait for ever for an earlier one that is not taken in', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const first = await stage(t, channel, testMessage({ from: 'v-1', text: 'one' }));
    const second = await stage(t, channel, testMessage({ from: 'v-1', text: 'two' }));
    await ingestStaged(jobContext(t, second), { turnWaitMs: 200 });
    expect((await messageRow(t, second))?.state).toBe('stored');
    expect((await messageRow(t, first))?.state).toBe('staged');
    await ingestStaged(jobContext(t, first));
    expect((await messageRow(t, first))?.state).toBe('stored');
    expect(await recordsOf(t, 'inbox_conversation')).toHaveLength(1);
  }, 60_000);

  it('the same phone number in two spellings is one lead; no key is a new lead named by the identity or the catalog', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    await stage(t, channel, testMessage({ from: 'p-1', phone: '+1 (512) 555-0100' }));
    await stage(t, channel, testMessage({ from: 'p-2', phone: '+15125550100' }));
    await stage(t, channel, testMessage({ from: 'n-1', name: 'Noor' }));
    await stage(t, channel, testMessage({ from: 'n-2', name: null }));
    expect(await run(t)).toEqual(['done', 'done', 'done', 'done']);
    const leads = await recordsOf(t, 'lead');
    expect(leads).toHaveLength(3);
    const names = leads.map((l) => fieldValue(t, 'lead', l, 'name')).sort();
    expect(names).toEqual([inboxText('lead.unknown'), 'Noor', 'Pat'].sort());
    const byPhone = leads.find((l) => fieldValue(t, 'lead', l, 'phone') === '+15125550100');
    expect(byPhone).toBeDefined();
    const conversations = await recordsOf(t, 'inbox_conversation');
    expect(conversations).toHaveLength(4);
    expect(
      conversations.filter((c) => fieldValue(t, 'inbox_conversation', c, 'lead') === byPhone?.id),
    ).toHaveLength(2);
  }, 60_000);

  it('a key held by a lead of tenant B is never found from tenant A', async () => {
    const b = await fresh();
    await stage(b, await addChannel(b, 'test'), testMessage({ email: 'both@example.test' }));
    expect(await run(b)).toEqual(['done']);
    const [leadOfB] = await recordsOf(b, 'lead');
    const a = await fresh();
    await stage(a, await addChannel(a, 'test'), testMessage({ email: 'both@example.test' }));
    expect(await run(a)).toEqual(['done']);
    const leadsOfA = await recordsOf(a, 'lead');
    expect(leadsOfA).toHaveLength(1);
    expect(leadsOfA[0]?.id).not.toBe(leadOfB?.id);
    expect((await recordsOf(b, 'lead')).map((l) => l.version)).toEqual([leadOfB?.version]);
  }, 60_000);

  it('after three messages the unread count is 3 and the lead and conversation show the latest, whatever the order they ran in', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    const t1 = '2025-03-01T10:00:00.000Z';
    const t2 = '2025-03-01T11:00:00.000Z';
    const t3 = '2025-03-01T12:00:00.000Z';
    const long = `Latest\n${'x'.repeat(300)}`;
    await stage(t, channel, testMessage({ from: 'v-3', text: 'second', sentAt: t2 }));
    await stage(t, channel, testMessage({ from: 'v-3', text: long, sentAt: t3 }));
    await stage(t, channel, testMessage({ from: 'v-3', text: 'first', sentAt: t1 }));
    expect(await run(t)).toEqual(['done', 'done', 'done']);
    const [lead] = await recordsOf(t, 'lead');
    const [conversation] = await recordsOf(t, 'inbox_conversation');
    const preview = `Latest ${'x'.repeat(193)}`;
    expect(preview).toHaveLength(200);
    expect(sameInstant(fieldValue(t, 'lead', lead, 'last_message_at'), t3)).toBe(true);
    expect(fieldValue(t, 'lead', lead, 'last_message_preview')).toBe(preview);
    expect(fieldValue(t, 'lead', lead, 'last_channel')).toBe('test');
    expect(fieldValue(t, 'lead', lead, 'channels')).toEqual(['test']);
    expect(
      sameInstant(fieldValue(t, 'inbox_conversation', conversation, 'last_message_at'), t3),
    ).toBe(true);
    expect(fieldValue(t, 'inbox_conversation', conversation, 'last_message_preview')).toBe(preview);
    const state = await leadState(t, lead?.id);
    expect(state?.unread_count).toBe(3);
    expect(sameInstant(state?.last_inbound_at, t3)).toBe(true);
    expect(sameInstant(state?.last_message_at, t3)).toBe(true);
    const [thread] = await rows<{ message_seq: number; last_message_at: string }>(
      t,
      `select message_seq, to_json(last_message_at) #>> '{}' as last_message_at
         from tenant.inbox_threads where tenant_id = $1::uuid`,
    );
    expect(thread?.message_seq).toBe(3);
    expect(sameInstant(thread?.last_message_at, t3)).toBe(true);
  }, 60_000);

  it('a conversation or a lead a member deleted is detached: the next message makes new records', async () => {
    const t = await fresh();
    const channel = await addChannel(t, 'test');
    await stage(t, channel, testMessage({ from: 'v-del', text: 'first' }));
    expect(await run(t)).toEqual(['done']);
    const { store, bindings } = await inboxRecords(t.tenantId);
    const conversationType = bindings.inbox_conversation.typeId;
    const [first] = await recordsOf(t, 'inbox_conversation');
    await store.remove(conversationType, first?.id as string, {
      expectedVersion: first?.version as number,
    });
    const second = await stage(t, channel, testMessage({ from: 'v-del', text: 'second' }));
    await run(t);
    expect((await messageRow(t, second))?.state).toBe('stored');
    const [replacement] = await recordsOf(t, 'inbox_conversation');
    expect(replacement?.id).not.toBe(first?.id);
    expect((await messageRow(t, second))?.conversation_id).toBe(replacement?.id);
    const [lead] = await recordsOf(t, 'lead');
    expect(fieldValue(t, 'inbox_conversation', replacement, 'lead')).toBe(lead?.id);

    // The lead goes too (its conversation first: the reference blocks the delete).
    await store.remove(conversationType, replacement?.id as string, {
      expectedVersion: replacement?.version as number,
    });
    await store.remove(bindings.lead.typeId, lead?.id as string, {
      expectedVersion: lead?.version as number,
    });
    const third = await stage(t, channel, testMessage({ from: 'v-del', text: 'third' }));
    await run(t);
    expect((await messageRow(t, third))?.state).toBe('stored');
    const leads = await recordsOf(t, 'lead');
    expect(leads).toHaveLength(1);
    expect(leads[0]?.id).not.toBe(lead?.id);
    const conversations = await recordsOf(t, 'inbox_conversation');
    expect(conversations).toHaveLength(1);
    expect(fieldValue(t, 'inbox_conversation', conversations[0], 'lead')).toBe(leads[0]?.id);
    expect(await leadState(t, lead?.id)).toBeUndefined();
    expect((await leadState(t, leads[0]?.id))?.unread_count).toBe(1);
  }, 60_000);

  it('a stale binding stops the job with inbox_binding_stale and leaves the row staged', async () => {
    const t = await fresh();
    const messageId = await stage(t, await addChannel(t, 'test'), testMessage());
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_settings
            set bindings = jsonb_set(bindings, '{lead,fields,name}', to_jsonb($2::text))
          where tenant_id = $1::uuid`,
        [tx.tenantId, newId()],
      ),
    );
    await expect(ingestStaged(jobContext(t, messageId))).rejects.toMatchObject({
      code: 'inbox_binding_stale',
    });
    const row = await messageRow(t, messageId);
    expect(row?.state).toBe('staged');
    expect(row?.payload).not.toBeNull();
    expect(
      await rows(t, 'select 1 from tenant.inbox_identities where tenant_id = $1::uuid'),
    ).toEqual([]);
  }, 60_000);
});
