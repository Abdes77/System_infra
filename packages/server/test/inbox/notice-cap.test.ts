// The cap on staff notices from website chats (TINB4S08b): anyone may open any number of chats, so of
// the chats the AI could not answer at most `CHAT_NOTICES_PER_HOUR` tell staff one by one within an
// hour, and one closing notice per member stands for the others. Other channels, and an emergency the
// model named, are never held back. Through the real ingest and reply job with a scripted model, as in
// `ai/cannot-answer.test.ts`. The tests are one story of one tenant, in order.
import { setTimeout } from 'node:timers/promises';
import { commitChange, type Json, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { CHAT_NOTICES_PER_HOUR, notifyUnanswered } from '../../src/inbox/ai/reply/handoff.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import type { NormalizedInbound } from '../../src/inbox/channels/contract.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { MAX_OUTBOUND_PER_CHANNEL_PER_DAY } from '../../src/inbox/limits.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { renderWithAccess } from '../../src/notifications/render.ts';
import { sameHoursOn, TEST_BUSINESS } from './ai/fixtures.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
  unique,
} from './support.ts';

const CHATS = 30;
const HELD = CHATS - CHAT_NOTICES_PER_HOUR;
/** The CRM template's role `admin`: reads and updates every conversation. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
const EVERY_DAY = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
interface Chat {
  from: string;
  conversationId: string;
}

let t: InboxTenant;
let widget: StageChannel;
let mail: StageChannel;
/** A second website chat. */
let full: StageChannel;
/** Two members who are told of every chat. */
let ann: string;
let ben: string;
let chats: Chat[];
let customer: Chat;
let more: Chat;
let urgent: Chat;
let broken: Chat;

/** A message of `from`, staged and stored by the ingest; its conversation. */
async function write(from = unique('visitor-'), channel = widget): Promise<Chat> {
  const message =
    channel.kind === 'email'
      ? emailMessage({ from: `${from}@mail.test`, thread: null })
      : { ...testMessage({ from, text: 'I need help with my roof.' }), channel: channel.kind };
  const { messageId } = await stageInbound(t.db, channel, message as NormalizedInbound);
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  return { from, conversationId: (await messageRow(t, messageId))?.conversation_id as string };
}

/** One run of the reply job for the conversation; a model that is down, or a full channel, is expected. */
async function run(conversationId: string, lastAttempt = false): Promise<void> {
  const eventId = newId();
  const payload: Json = { conversationId, messageId: newId(), direction: 'in', author: 'customer' };
  const ctx: JobContext = {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: lastAttempt ? 3 : 1,
    lastAttempt,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: { id: eventId, topic: INBOX_MESSAGE_STORED, payload, createdAt: new Date() },
    idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
  await runReply(ctx).catch((error: Error & { issues?: { code: string }[] }) => {
    if (error.issues?.[0]?.code === 'inbox_send_limit') return;
    if (error.message !== 'the provider is down') throw error;
  });
}

/** The business is open at any hour, or never and says nothing while it is closed. */
const office = (open: boolean) =>
  inChange(t.db, (tx) => {
    const ai = {
      enabled: true,
      business: { ...TEST_BUSINESS, timeZone: 'UTC' },
      hours: {
        weekly: sameHoursOn(open ? EVERY_DAY : [], '00:00', '23:59'),
        usFederalHolidays: false,
        afterHoursMode: open ? 'normal' : 'silent',
      },
    };
    return tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    );
  });

/** Every notice so far was an hour ago. */
const anHourLater = () =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.notifications set created_at = created_at - interval '61 minutes'
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );

/** How many transactions wait for the lock the count of the tenant's notices is taken under. */
const waitingForTheCount = () =>
  withConn('admin', 'tenant', async (c) => {
    const [found] = await c.query(
      `select count(*)::int as n from pg_locks
        where locktype = 'advisory' and objsubid = 1 and not granted
          and (classid::bigint << 32) | objid::bigint = hashtextextended($1, 0)`,
      [`inbox.unanswered:${t.tenantId}`],
    );
    return Number((found as { n: number }).n);
  });

/**
 * Tells staff of all `held` chats in changes that really overlap: a run that has read the count
 * writes nothing before each of the others has read it too, or waits for the lock.
 */
async function tellOverlapped(held: Chat[]): Promise<void> {
  const { bindings } = await inboxRecords(t.tenantId);
  const notice = { typeId: bindings.inbox_conversation.typeId, userIds: [ann, ben] };
  let counted = 0;
  const holding = (tx: TenantWriteTx): TenantWriteTx => {
    let first = true;
    return {
      ...tx,
      tenantId: tx.tenantId,
      query: async (sql, params) => {
        if (first && sql.includes('insert into tenant.notifications')) {
          first = false;
          counted += 1;
          while (counted + (await waitingForTheCount()) < held.length) await setTimeout(5);
        }
        return tx.query(sql, params);
      },
    };
  };
  await Promise.all(
    held.map(({ conversationId }) =>
      inChange(t.db, (tx) => notifyUnanswered(holding(tx), notice, conversationId, 'limit')),
    ),
  );
  expect(counted).toBe(held.length);
}

/** What the model does: it is past the limit, down, or names an emergency and answers or breaks off. */
function model(
  state: 'limit' | 'down' | 'emergency' | 'emergency, then down',
  meanwhile?: () => Promise<unknown>,
): void {
  inboxModelHooks.runtime = {
    get: async () =>
      ({ limits: state === 'limit' ? { aiRequests: 0 } : {} }) as unknown as TenantState,
  };
  const result = (
    content: GenerateResult['content'],
    unified: 'stop' | 'tool-calls',
  ): GenerateResult => ({
    content,
    finishReason: { unified, raw: unified },
    usage: {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    },
    warnings: [],
  });
  let calls = 0;
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      calls += 1;
      if (calls === 1) await meanwhile?.();
      if (state.startsWith('emergency') && calls === 1) {
        const input = JSON.stringify({ reason: 'Gas smell.', urgency: 'high' });
        const call = { toolCallId: newId(), toolName: 'handoff_to_human', input };
        return result([{ type: 'tool-call', ...call }], 'tool-calls');
      }
      if (state === 'emergency') return result([{ type: 'text', text: 'Please get out.' }], 'stop');
      throw new Error('the provider is down');
    },
  });
}

interface Told extends Record<string, unknown> {
  id: string;
  user_id: string;
  kind: string;
  record_id: string | null;
  subject: Record<string, unknown>;
  inbox: boolean;
  email_state: string;
  push_state: string;
  unread: boolean;
}
/** The staff notices of the tenant within the hour: shown ones, closing ones and those held back. */
async function told(user = ann) {
  const all = await rows<Told>(
    t,
    `select id, user_id, kind, record_id, subject, inbox, email_state, push_state,
            read_at is null and archived_at is null as unread
       from tenant.notifications
      where tenant_id = $1::uuid and user_id = $2::uuid and kind <> 'inbox.message.received'
        and created_at > now() - interval '1 hour'
      order by created_at, id`,
    [user],
  );
  const isClosing = (n: Told) => n.record_id === null;
  const isHeld = (n: Told) => !isClosing(n) && 'window' in n.subject;
  return {
    each: all.filter((n) => !isClosing(n) && !isHeld(n)),
    closing: all.filter(isClosing),
    held: all.filter(isHeld),
    of: (chat: Chat) =>
      all
        .filter((n) => n.record_id === chat.conversationId)
        .map((n) => ({ kind: n.kind, held: isHeld(n), email: n.email_state })),
  };
}

/** How often the job that mails a notification was queued for each of `ids`. */
const mailed = async (ids: string[]) =>
  (
    await rows<{ id: string }>(
      t,
      `select payload->>'notificationId' as id from tenant.outbox
        where tenant_id = $1::uuid and topic = 'job.notifications.deliver'
          and payload->>'notificationId' = any($2::text[])`,
      [ids],
    )
  ).length;

beforeAll(async () => {
  t = await inboxTenant('incap');
  await grantFeatures(t.tenantId, [
    'inbox.core',
    'inbox.ai.reply',
    'notifications.inbox',
    'notifications.email',
  ]);
  [widget, mail] = [await addChannel(t, 'widget'), await addChannel(t, 'email')];
  full = await addChannel(t, 'widget');
  const member = async () => {
    const id = await findOrCreateUser(`${unique('m')}@inbox-cap.test`);
    await addOrganizationMember(t.tenantId, id);
    const by = { userId: null, staffId: null, requestId: 'notice-cap-test' };
    await setUserRoles(t.db, by, id, [ADMIN_ROLE]);
    return id;
  };
  [ann, ben] = [await member(), await member()];
  await office(true);
  await inChange(t.db, async (tx) => {
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
  const written: Chat[] = [];
  const queue = Array.from({ length: CHATS + 3 }, () => () => write());
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let next = queue.pop(); next; next = queue.pop()) written.push(await next());
    }),
  );
  [more, urgent, broken] = written.splice(0, 3) as [Chat, Chat, Chat];
  chats = written;
  customer = await write(unique('customer-'), mail);
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  inboxModelHooks.writeUsage = async () => {};
}, 60_000);

afterAll(async () => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
});

describe('website chats the AI cannot answer', () => {
  it('30 at once: staff get 5 notices and one that says 25 more, and every writer is told', async () => {
    model('limit');
    await Promise.all(chats.map((chat) => run(chat.conversationId)));

    for (const user of [ann, ben]) {
      const { each, closing, held } = await told(user);
      expect(each).toHaveLength(CHAT_NOTICES_PER_HOUR);
      expect(closing).toHaveLength(1);
      expect(closing[0]?.subject).toEqual({
        cause: 'more',
        window: expect.any(String),
        count: HELD,
      });
      // One instant email for each of the six, none for what was held back.
      const shown = [...each, ...closing];
      expect(shown.every((n) => n.inbox && n.email_state === 'queued')).toBe(true);
      expect(await mailed(shown.map((n) => n.id))).toBe(shown.length);
      expect(new Set(held.map((n) => n.record_id)).size).toBe(HELD);
      expect(held.some((n) => n.inbox || n.email_state !== 'none' || n.push_state !== 'none')).toBe(
        false,
      );
      expect(await mailed(held.map((n) => n.id))).toBe(0);
    }

    const [state] = await rows<{ writers: number; waiting: number }>(
      t,
      `select (select count(distinct m.conversation_id)::int from tenant.inbox_messages m
                where m.tenant_id = $1::uuid and m.direction = 'out' and m.state = 'queued'
                  and m.conversation_id = any($2::uuid[])) as writers,
              (select count(*)::int from tenant.inbox_threads th
                where th.tenant_id = $1::uuid and th.conversation_id = any($2::uuid[])
                  and th.state = 'open' and th.handled_through_seq < th.message_seq) as waiting`,
      [chats.map((chat) => chat.conversationId)],
    );
    expect(state).toEqual({ writers: CHATS, waiting: CHATS });
  });

  it('the closing notice says how many wait and where to look, about no record', async () => {
    const [closing] = (await told()).closing;
    const text = renderWithAccess(
      {
        id: closing?.id as string,
        kind: closing?.kind as string,
        actorUserId: null,
        typeId: null,
        recordId: null,
        subject: closing?.subject,
        text: null,
      },
      undefined,
      'en',
      new Map(),
    );
    expect(text.title).toBe(`More website chats are waiting for an answer: ${HELD}`);
    expect(text.body).toContain(`${HELD} more did not`);
    expect(text.body).toContain('list of conversations in the inbox');
  });

  it("an email customer's message in the same hour still tells staff", async () => {
    model('limit');
    await run(customer.conversationId);
    expect((await told()).of(customer)).toEqual([
      { kind: 'inbox.unanswered', held: false, email: 'queued' },
    ]);
  });

  it('one more chat: the number grows, unread again and without a second email; the same chat counts once', async () => {
    // The next one is Ben's alone.
    const { store, bindings } = await inboxRecords(t.tenantId);
    const { typeId, fields } = bindings.inbox_conversation;
    const record = await store.get(typeId, more.conversationId);
    await store.update(typeId, more.conversationId, {
      expectedVersion: record?.version as number,
      values: { [fields.assignee as string]: ben },
    });
    const before = { ann: await told(ann), ben: await told(ben) };
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.notifications set read_at = now(), archived_at = now()
          where tenant_id = $1::uuid and record_id is null`,
        [tx.tenantId],
      ),
    );
    model('limit');
    await run(more.conversationId);
    // Held back once more in the same hour, for another cause.
    model('down');
    await run(more.conversationId, true);
    const after = await told(ben);
    expect(after.held.filter((n) => n.record_id === more.conversationId)).toHaveLength(2);
    expect(after.closing).toHaveLength(1);
    expect(after.closing[0]).toMatchObject({ id: before.ben.closing[0]?.id, unread: true });
    expect(after.closing[0]?.subject.count).toBe(HELD + 1);
    expect(await mailed([after.closing[0]?.id as string])).toBe(1);
    // Ann was not to be told of it, so her number stays, and stays read.
    expect((await told(ann)).closing).toEqual([{ ...before.ann.closing[0], unread: false }]);
  });

  it('an emergency the model names is told at once', async () => {
    model('emergency');
    await run(urgent.conversationId);
    expect((await told()).of(urgent)).toEqual([
      { kind: 'inbox.handoff', held: false, email: 'queued' },
    ]);
  });

  it('also when the call breaks off after it, on the first attempt, and only once', async () => {
    // Held back before in this hour for the same cause: that does not stand for the emergency.
    model('down');
    await run(broken.conversationId, true);
    expect((await told()).of(broken)).toEqual([
      { kind: 'inbox.unanswered', held: true, email: 'none' },
    ]);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set ai_paused_until = null, ai_paused_reason = null
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, broken.conversationId],
      ),
    );
    model('emergency, then down');
    await run(broken.conversationId);
    const raised = [
      { kind: 'inbox.unanswered', held: true, email: 'none' },
      { kind: 'inbox.handoff', held: false, email: 'queued' },
    ];
    expect((await told()).of(broken)).toEqual(raised);
    model('down');
    await run(broken.conversationId, true);
    expect((await told()).of(broken)).toEqual(raised);
  });

  const once = [{ kind: 'inbox.handoff', held: false, email: 'queued' }];

  it('nor does the attempt that succeeds after it tell staff again, in office hours as after hours', async () => {
    const [open, closed] = [await write(), await write()];
    model('emergency, then down');
    await run(open.conversationId);
    expect((await told()).of(open)).toEqual(once);
    // The writer adds a word before the retry: it is still the same emergency.
    await write(open.from);
    model('emergency');
    await run(open.conversationId);
    for (const user of [ann, ben]) expect((await told(user)).of(open)).toEqual(once);

    await office(false);
    model('emergency, then down');
    await run(closed.conversationId);
    model('emergency');
    await run(closed.conversationId);
    await office(true);
    for (const user of [ann, ben]) expect((await told(user)).of(closed)).toEqual(once);

    const paused = await rows<{ paused: boolean }>(
      t,
      `select ai_paused_until = 'infinity' as paused from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = any($2::uuid[])`,
      [[open.conversationId, closed.conversationId]],
    );
    expect(paused).toEqual([{ paused: true }, { paused: true }]);
  });

  it('a later handover, of messages after the ones staff were told of, is told', async () => {
    const chat = await write();
    model('emergency, then down');
    await run(chat.conversationId);
    model('emergency');
    await run(chat.conversationId);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_threads set ai_paused_until = null, ai_paused_reason = null
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, chat.conversationId],
      ),
    );
    await write(chat.from);
    model('emergency');
    await run(chat.conversationId);
    expect((await told()).of(chat)).toEqual([...once, ...once]);
  });

  it('an emergency whose turn cannot be written, or whose writer opts out meanwhile, is told at once', async () => {
    const [unwritten, left] = [await write(undefined, full), await write()];
    // The channel takes no more messages today, so the reply is refused.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state, command_id)
         select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), $3::uuid, 'out', 'sent',
                gen_random_uuid()
           from generate_series(1, $4::int)`,
        [tx.tenantId, t.bindings.inbox_message.typeId, full.id, MAX_OUTBOUND_PER_CHANNEL_PER_DAY],
      ),
    );
    model('emergency');
    await run(unwritten.conversationId);
    expect((await told()).of(unwritten)).toEqual(once);
    model('limit');
    await run(unwritten.conversationId, true);
    expect((await told()).of(unwritten)).toEqual(once);

    model('emergency', () =>
      inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_identities i set opted_out_at = now()
             from tenant.inbox_threads th
            where i.tenant_id = $1::uuid and th.tenant_id = i.tenant_id
              and th.identity_id = i.id and th.conversation_id = $2::uuid`,
          [tx.tenantId, left.conversationId],
        ),
      ),
    );
    await run(left.conversationId);
    expect((await told()).of(left)).toEqual(once);
  });

  it('the next hour starts anew', async () => {
    const [old] = (await told()).closing;
    await anHourLater();
    const again = chats.slice(0, CHAT_NOTICES_PER_HOUR + 2);
    await Promise.all(again.map((chat) => write(chat.from)));
    model('limit');
    await Promise.all(again.map((chat) => run(chat.conversationId)));
    const { each, closing, held } = await told();
    expect(each).toHaveLength(CHAT_NOTICES_PER_HOUR);
    expect(held).toHaveLength(2);
    expect(closing).toHaveLength(1);
    expect(closing[0]).toMatchObject({ email_state: 'queued', subject: { count: 2 } });
    expect(closing[0]?.id).not.toBe(old?.id);
    // The number of the hour before is as it was at its end.
    const [was] = await rows<Told>(
      t,
      `select subject from tenant.notifications where tenant_id = $1::uuid and id = $2::uuid`,
      [old?.id],
    );
    expect(was?.subject).toEqual(old?.subject);
  });

  it('runs that overlap do not pass the cap together', async () => {
    await anHourLater();
    // As many as fit in one database pool.
    const held = chats.slice(0, CHAT_NOTICES_PER_HOUR + 3);
    await tellOverlapped(held);
    for (const user of [ann, ben]) {
      const { each, closing } = await told(user);
      expect(each).toHaveLength(CHAT_NOTICES_PER_HOUR);
      expect(closing.map((n) => n.subject.count)).toEqual([3]);
    }
  });
});
