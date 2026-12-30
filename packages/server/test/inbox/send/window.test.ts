// The messaging window (step TINB2S07; autobuild/SPEC.md QINB.25, QINB.26; KPI KINB5): no free text
// reaches a customer outside Meta's window. Checked twice: by `inbox.messages.send` before the
// message is queued, and by the send job `inbox.send` before each part.
//
// The cases of the source's `packages/pipeline/src/send/window.db.test.ts` (ported to this inbox):
//   - "sends free-form text inside the 24 hours": WhatsApp, 23 hours → sent.
//   - "never sends free-form text after 24 hours: without a template the message fails": 25 hours
//     → `failed` `inbox_window_closed`, nothing reaches the Graph API.
//   - "checks the window again when sending: without a template nothing free-form goes out": a
//     window that closes between the procedure and the job (a few seconds) → the job fails it.
//   - The source's template fallback cases ("replaces the message with the approved template…",
//     "asks for a template for a person's reply…", the two "checks again… takes the template" and
//     "falls back once when the provider says…") are not ported: the spec refuses with a hint
//     instead of silently sending a template (docs/DECISIONS.md, TINB2S07); a template is the
//     member's own choice here (the matrix below), and a provider's own window refusal ends
//     `failed` with Meta's code (`whatsapp/send.test.ts`).
// Then the set: the three Meta kinds × inside 24 hours, between 24 hours and 7 days, after 7 days ×
// a member and the AI × text and template, through the procedure and through the job, and the
// window closing between two parts. A fake Graph API (both Meta fakes behind one server) counts
// every free text that reached it while the conversation's window did not allow it: KINB5, 0.
import type { Json } from '@erp/db';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createTestEgress, type RecordedRequest, startTestServer } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { WHATSAPP_MEDIA_HOST } from '../../../src/connectors/index.ts';
import { type InboxBindings, publishedSchema, readBinding } from '../../../src/inbox/binding.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { releaseLead } from '../../../src/inbox/handoff/locks.ts';
import { ingestStaged } from '../../../src/inbox/ingest.ts';
import { parseMetaMessagingWebhook } from '../../../src/inbox/messenger/webhook.ts';
import { GRAPH_HOST } from '../../../src/inbox/meta/graph.ts';
import { queueOutbound } from '../../../src/inbox/outbound.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { INBOX_SEND_JOB, runSend, sendHooks } from '../../../src/inbox/send/job.ts';
import { messagingWindow, windowVerdict } from '../../../src/inbox/send/window.ts';
import { stageInbound } from '../../../src/inbox/stage.ts';
import { parseWhatsAppWebhook } from '../../../src/inbox/whatsapp/webhook.ts';
import { testApp } from '../../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../../procedures/support.ts';
import { createFakeMetaGraph } from '../messenger/fake-graph.ts';
import { INBOUND_FIXTURES } from '../messenger/fixtures.ts';
import {
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  type MetaChannel,
  type MetaKind,
  messageRow,
  metaChannel,
  releaseFixtureRoutes,
  rows,
  uniqueGraphId,
} from '../support.ts';
import { createFakeGraph } from '../whatsapp/fake-graph.ts';
import { inboundMessage } from '../whatsapp/fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const KINDS: MetaKind[] = ['whatsapp', 'messenger', 'instagram'];
/** Inside the 24 hours, between 24 hours and 7 days, after 7 days. */
const AGES = { inside: 1, between: 30, after: 8 * 24 } as const;
type Age = keyof typeof AGES;
const TEMPLATE = {
  name: 'follow_up_check_in',
  language: 'en_US',
  params: { first_name: 'Pat', business_name: 'Summit Roofing' },
};
const TEMPLATE_BODY =
  'Hi {{first_name}}, this is {{business_name}} following up. Reply here to pick up where we left off.';

const app = testApp();
let ws: Workspace;
let t: InboxTenant;
let admin: Member;
const channels = {} as Record<MetaKind, MetaChannel>;
/** The Instagram channel's Page (its sends go to the Page's `/messages`). */
const igPage = uniqueGraphId();

// ---- The fake Graph API, with the window as the customer sees it ----

const wa = createFakeGraph();
const meta = createFakeMetaGraph();
/** The kind of each account id a send goes to (`/{id}/messages`). */
const accountKinds = new Map<string, MetaKind>();
/** When each customer last wrote, as the test set it (ms). */
const lastInbound = new Map<string, number>();
/** Free texts that reached the Graph API while the window did not allow them (KINB5). */
let outside = 0;
/** Free texts that reached it while the window allowed them. */
let inside = 0;

/** Whether `body`, a send of `kind`, is a free text the window allows now. */
function judge(kind: MetaKind, body: Record<string, unknown>): void {
  let recipient: string;
  let tagged = false;
  if (kind === 'whatsapp') {
    if (body.type !== 'text') return;
    recipient = String(body.recipient ?? body.to);
  } else {
    const message = body.message as { text?: unknown } | undefined;
    if (body.sender_action !== undefined || typeof message?.text !== 'string') return;
    recipient = (body.recipient as { id: string }).id;
    tagged = body.messaging_type === 'MESSAGE_TAG' && body.tag === 'HUMAN_AGENT';
  }
  const last = lastInbound.get(recipient);
  const age = last === undefined ? Number.POSITIVE_INFINITY : Date.now() - last;
  const allowed = age < 24 * HOUR || (kind === 'messenger' && tagged && age < 7 * 24 * HOUR);
  if (allowed) inside += 1;
  else outside += 1;
}

function handle(req: RecordedRequest) {
  const path = req.path.replace(/^\/v\d+\.\d+/, '');
  const account = /^\/(\d+)\//.exec(path)?.[1];
  const kind = account === undefined ? undefined : accountKinds.get(account);
  if (req.method === 'POST' && /^\/\d+\/messages$/.test(path) && kind !== undefined) {
    judge(kind, JSON.parse(req.body) as Record<string, unknown>);
  }
  return kind === 'whatsapp' ? wa.handle(req) : meta.handle(req);
}

let closeServer: () => Promise<void> = async () => {};

// ---- The tenant and its conversations ----

interface Conversation {
  kind: MetaKind;
  age: Age;
  conversationId: string;
  leadId: string;
  customer: string;
}
const conversations: Conversation[] = [];
const conversationOf = (kind: MetaKind, age: Age) =>
  conversations.find((c) => c.kind === kind && c.age === age) as Conversation;

/** A customer's message on `kind`, written now, staged and ingested; its conversation and lead. */
async function receive(kind: MetaKind): Promise<Omit<Conversation, 'age'>> {
  const channel = channels[kind];
  let message: NormalizedInbound | undefined;
  let customer: string;
  if (kind === 'whatsapp') {
    customer = `US.${Date.now()}${Math.floor(Math.random() * 1e6)}`;
    const body = inboundMessage(
      'text',
      { text: { body: 'Do you fix roofs?' } },
      {
        phoneNumberId: channel.externalId,
        fromUserId: customer,
        from: null,
        id: `wamid.${newId()}`,
        timestamp: String(Math.floor(Date.now() / 1000)),
      },
    );
    [message] = parseWhatsAppWebhook(JSON.stringify(body), new Date()).messages;
  } else {
    customer = uniqueGraphId();
    meta.profiles.set(customer, { name: 'Pat Doe' });
    const body = INBOUND_FIXTURES.text('Do you fix roofs?', {
      channel: kind,
      from: customer,
      accountId: channel.externalId,
      timestamp: Date.now(),
    });
    [message] = parseMetaMessagingWebhook(JSON.stringify(body), {
      channel: kind,
      appId: null,
      now: new Date(),
    }).messages;
  }
  if (message === undefined) throw new Error('the fixture gave no message');
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId));
  const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
  const [ids] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_threads th
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where th.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
    [conversationId],
  );
  lastInbound.set(customer, Date.now());
  return { kind, conversationId, leadId: ids?.lead_id as string, customer };
}

/** Sets when the customer last wrote: `ms` ago, in the thread and in the fake's view. */
async function lastWrote(c: { conversationId: string; customer: string }, ms: number) {
  const at = Date.now() - ms;
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads set last_inbound_at = $3::timestamptz
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, c.conversationId, new Date(at).toISOString()],
    ),
  );
  lastInbound.set(c.customer, at);
}

beforeAll(async () => {
  const server = await startTestServer(handle);
  closeServer = () => server.close();
  const target = { address: '127.0.0.1', port: server.port };
  setEgressForTests(
    createTestEgress({
      resolve: { [GRAPH_HOST]: ['127.0.0.1'], [WHATSAPP_MEDIA_HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [GRAPH_HOST]: target, [WHATSAPP_MEDIA_HOST]: target },
    }),
  );

  ws = await crmWorkspace('standard');
  admin = ws.members.admin;
  // `inbox.ai.reply`: a member approves a draft of the AI (its settings stay off).
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.ai.reply']);
  const bound = await answer(app.as(admin.session, ws.host).call('inbox.settings.bind', undefined));
  expect(bound.status).toBe(200);
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
  for (const kind of KINDS) {
    channels[kind] = await metaChannel(t, kind, {
      externalId: uniqueGraphId(),
      ...(kind === 'instagram' ? { pageId: igPage } : {}),
    });
  }
  accountKinds.set(channels.whatsapp.externalId, 'whatsapp');
  accountKinds.set(channels.messenger.externalId, 'messenger');
  accountKinds.set(igPage, 'instagram');
  accountKinds.set(channels.instagram.externalId, 'instagram');
  // An approved template of the WhatsApp channel.
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_wa_templates
         (tenant_id, channel_id, name, language, status, components, external_id)
       values ($1::uuid, $2::uuid, $3, $4, 'approved', $5::jsonb, '9001')`,
      [
        tx.tenantId,
        channels.whatsapp.id,
        TEMPLATE.name,
        TEMPLATE.language,
        JSON.stringify([{ type: 'BODY', text: TEMPLATE_BODY }]),
      ],
    ),
  );
  for (const kind of KINDS) {
    for (const age of Object.keys(AGES) as Age[]) {
      const c = await receive(kind);
      await lastWrote(c, AGES[age] * HOUR);
      conversations.push({ ...c, age });
    }
  }
}, 120_000);

afterEach(() => {
  sendHooks.afterPart = null;
});

afterAll(async () => {
  sendHooks.afterPart = null;
  setEgressForTests(null);
  await closeServer();
  await releaseFixtureRoutes();
}, 30_000);

// ---- Sending ----

const call = (path: string, input: unknown) =>
  answer<{ row: { id: string }; deliveryState: { state: string } | null }>(
    app.as(admin.session, ws.host).call(path, input),
  );
const codesOf = (data: unknown): string[] =>
  ((data as { data?: { issues?: { code: string }[] } }).data?.issues ?? []).map((i) => i.code);
const hintOf = (data: unknown): string | undefined =>
  (data as { data?: { issues?: { message?: string }[] } }).data?.issues?.[0]?.message;

/** The job context of a run of `inbox.send` for `messageId`, as the runner builds it. */
function sendContext(messageId: string): JobContext {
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

const outRow = async (messageId: string) =>
  (
    await rows<{ state: string; error_code: string | null; payload: unknown }>(
      t,
      `select state, error_code, payload from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [messageId],
    )
  )[0];
const partCount = async (messageId: string) =>
  Number(
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.inbox_message_parts
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [messageId],
      )
    )[0]?.n,
  );

/** Queues a message straight through `queueOutbound` (no procedure: the job's own check). */
async function queue(
  c: Conversation | { conversationId: string },
  author: 'member' | 'ai',
  message: 'text' | 'template',
  text = 'Are you still interested in the roof check?',
): Promise<{ messageId: string } | { refused: string[] }> {
  const { store } = await inboxRecords(t.tenantId);
  try {
    const queued = await queueOutbound(
      t.db,
      { userId: author === 'member' ? admin.userId : null, staffId: null, requestId: newId() },
      {
        conversationId: c.conversationId,
        author,
        ...(message === 'text' ? { text } : { template: TEMPLATE }),
      },
      store,
    );
    return { messageId: queued.messageId };
  } catch (error) {
    return {
      refused: ((error as { issues?: { code: string }[] }).issues ?? []).map((i) => i.code),
    };
  }
}

/** The hold of a member's message lifted, as `inbox.conversations.release` does. */
const release = (c: Conversation) => inChange(t.db, (tx) => releaseLead(tx, [c.conversationId]));

/** What the rule says for one case: `sent` or refused. */
function expected(kind: MetaKind, age: Age, author: 'member' | 'ai', message: 'text' | 'template') {
  if (message === 'template') return kind === 'whatsapp' ? 'sent' : 'refused';
  if (age === 'inside') return 'sent';
  if (kind === 'messenger' && age === 'between' && author === 'member') return 'sent';
  return 'refused';
}

describe('messagingWindow (ported) and the spec rule', () => {
  it('opens for the policy hours after the last inbound message, the human-agent hours for a person', () => {
    const now = new Date('2026-12-18T12:00:00.000Z');
    const at = (hours: number) => new Date(now.getTime() - hours * HOUR);
    const whatsapp = {
      messagingWindow: {
        type: 'rolling',
        hours: 24,
        outside: 'template_only',
        humanAgentHours: null,
      },
    } as const;
    expect(messagingWindow(whatsapp, at(23), now)).toEqual({
      open: true,
      closesAt: '2026-12-18T13:00:00.000Z',
    });
    expect(messagingWindow(whatsapp, at(25), now, true).open).toBe(false);
    expect(messagingWindow(whatsapp, null, now)).toEqual({ open: false, closesAt: null });
    expect(messagingWindow({ messagingWindow: { type: 'none' } }, null, now)).toEqual({
      open: true,
      closesAt: null,
    });
    const messenger = {
      messagingWindow: {
        type: 'rolling',
        hours: 24,
        outside: 'human_agent_tag',
        humanAgentHours: 168,
      },
    } as const;
    expect(messagingWindow(messenger, at(30), now).open).toBe(false);
    expect(messagingWindow(messenger, at(30), now, true).open).toBe(true);
    expect(messagingWindow(messenger, at(170), now, true).open).toBe(false);

    const verdict = (
      kind: MetaKind,
      hours: number,
      author: 'member' | 'ai',
      message: 'text' | 'template',
    ) => windowVerdict({ kind, lastInboundAt: at(hours), now, author, message });
    expect(verdict('messenger', 30, 'member', 'text')).toMatchObject({
      ok: true,
      standardWindowOpen: false,
    });
    expect(verdict('messenger', 30, 'ai', 'text')).toEqual({
      ok: false,
      code: 'inbox_window_closed',
    });
    expect(verdict('instagram', 30, 'member', 'text')).toEqual({
      ok: false,
      code: 'inbox_window_closed',
    });
    expect(verdict('whatsapp', 30, 'ai', 'template')).toMatchObject({ ok: true });
    expect(verdict('whatsapp', 23, 'ai', 'text')).toMatchObject({
      ok: true,
      standardWindowOpen: true,
    });
    expect(
      windowVerdict({ kind: 'email', lastInboundAt: null, now, author: 'ai', message: 'text' }),
    ).toMatchObject({ ok: true });
  });
});

describe('the messaging window (KINB5)', () => {
  it('sends free-form text inside the 24 hours (source case)', async () => {
    const c = { ...(await receive('whatsapp')), age: 'inside' as Age };
    await lastWrote(c, 23 * HOUR);
    const queued = await queue(c, 'ai', 'text', 'Still there?');
    if (!('messageId' in queued)) throw new Error('refused');
    await runSend(sendContext(queued.messageId));
    expect((await outRow(queued.messageId))?.state).toBe('sent');
    expect(wa.sent().at(-1)).toMatchObject({ type: 'text', text: { body: 'Still there?' } });
  });

  it('never sends free-form text after 24 hours: the message fails and nothing is delivered (source case)', async () => {
    const c = { ...(await receive('whatsapp')), age: 'between' as Age };
    await lastWrote(c, 25 * HOUR);
    const before = wa.sent().length;
    const queued = await queue(c, 'ai', 'text', 'Still there?');
    if (!('messageId' in queued)) throw new Error('refused');
    await runSend(sendContext(queued.messageId));
    expect(await outRow(queued.messageId)).toMatchObject({
      state: 'failed',
      error_code: 'inbox_window_closed',
    });
    expect(wa.sent().length).toBe(before);
  });

  it('checks the window again when sending: a window closing between the procedure and the job sends nothing (source case)', async () => {
    const c = await receive('whatsapp');
    // Open for two more seconds.
    await lastWrote(c, 24 * HOUR - 2_000);
    const sent = await call('inbox.messages.send', {
      leadId: c.leadId,
      conversationId: c.conversationId,
      text: 'Did the photos come through?',
      commandId: newId(),
    });
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    const closesAt = (lastInbound.get(c.customer) as number) + 24 * HOUR;
    while (Date.now() <= closesAt) await new Promise((r) => setTimeout(r, 100));
    const before = wa.sent().length;
    await runSend(sendContext(sent.data.row.id));
    expect(await outRow(sent.data.row.id)).toMatchObject({
      state: 'failed',
      error_code: 'inbox_window_closed',
    });
    expect(wa.sent().length).toBe(before);
  });

  it('through the procedure: a member text and template on each Meta kind at each age', async () => {
    const outcomes: string[] = [];
    for (const c of conversations) {
      for (const message of ['text', 'template'] as const) {
        const want = expected(c.kind, c.age, 'member', message);
        const res = await call('inbox.messages.send', {
          leadId: c.leadId,
          conversationId: c.conversationId,
          ...(message === 'text' ? { text: 'A reply from the desk' } : { template: TEMPLATE }),
          commandId: newId(),
        });
        const label = `${c.kind} ${c.age} member ${message}`;
        if (want === 'refused') {
          expect(res.status, label).not.toBe(200);
          const codes = codesOf(res.data);
          expect(
            codes.some((code) => ['inbox_window_closed', 'inbox_template_channel'].includes(code)),
            `${label}: ${codes.join(',')}`,
          ).toBe(true);
          if (codes.includes('inbox_window_closed') && c.kind === 'whatsapp') {
            // The catalog's hint names the template.
            expect(hintOf(res.data)).toMatch(/template/);
          }
          outcomes.push(`${label}: refused`);
          continue;
        }
        expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(200);
        const id = res.data.row.id;
        await runSend(sendContext(id));
        expect((await outRow(id))?.state, label).toBe('sent');
        outcomes.push(`${label}: sent`);
      }
    }
    expect(outcomes.filter((o) => o.endsWith('sent'))).toEqual([
      'whatsapp inside member text: sent',
      'whatsapp inside member template: sent',
      'whatsapp between member template: sent',
      'whatsapp after member template: sent',
      'messenger inside member text: sent',
      'messenger between member text: sent',
      'instagram inside member text: sent',
    ]);
  });

  // One case per conversation (a Meta kind at an age): one case over all of them came near the
  // time limit. `jobOutcomes` holds what each did, so the case after them proves that together
  // they are every combination and judges the sends of all of them.
  const jobOutcomes: string[] = [];
  it.each(KINDS.flatMap((kind) => (Object.keys(AGES) as Age[]).map((age) => ({ kind, age }))))(
    'through the job: a member and the AI, text and template, on $kind $age',
    async ({ kind, age }) => {
      const c = conversationOf(kind, age);
      for (const author of ['member', 'ai'] as const) {
        for (const message of ['text', 'template'] as const) {
          const want = expected(c.kind, c.age, author, message);
          const label = `${c.kind} ${c.age} ${author} ${message}`;
          // The member's message before it held the lead (TINB3S07), so the AI's would be withheld
          // (`skipped`), not judged by the window: the member gives the lead back.
          if (author === 'ai') await release(c);
          const queued = await queue(c, author, message);
          if ('refused' in queued) {
            // Only a template off WhatsApp is refused when queued: the job has the window.
            expect(message === 'template' && c.kind !== 'whatsapp', label).toBe(true);
            expect(queued.refused, label).toEqual(['inbox_template_channel']);
            jobOutcomes.push(label);
            continue;
          }
          await runSend(sendContext(queued.messageId));
          const row = await outRow(queued.messageId);
          if (want === 'sent') {
            expect(row?.state, label).toBe('sent');
          } else {
            expect(row, label).toMatchObject({
              state: 'failed',
              error_code: 'inbox_window_closed',
            });
            expect(await partCount(queued.messageId), label).toBe(0);
          }
          jobOutcomes.push(label);
        }
      }
    },
  );

  it('through the job: the cases above are every kind, age, author and message, and only a member on Messenger between 24 hours and 7 days had the human-agent tag', () => {
    expect(jobOutcomes).toEqual(
      conversations.flatMap((c) =>
        ['member', 'ai'].flatMap((author) =>
          ['text', 'template'].map((message) => `${c.kind} ${c.age} ${author} ${message}`),
        ),
      ),
    );
    expect(jobOutcomes).toHaveLength(36);
    // A member's text on Messenger between 24 hours and 7 days went with the human-agent tag, and
    // the AI's never did.
    const tagged = meta
      .sent()
      .filter((body) => body.tag === 'HUMAN_AGENT')
      .map((body) => (body.recipient as { id: string }).id);
    expect(tagged.length).toBeGreaterThan(0);
    expect(new Set(tagged)).toEqual(new Set([conversationOf('messenger', 'between').customer]));
  });

  it("a draft of the AI a member approved keeps the AI's window: refused after 24 hours, no human-agent tag", async () => {
    const sentBodies = () => wa.sent().length + meta.sent().length;
    const { store } = await inboxRecords(t.tenantId);
    for (const kind of KINDS) {
      for (const age of ['inside', 'between'] as const) {
        const c = conversationOf(kind, age);
        const label = `${kind} ${age} approved draft`;
        const { messageId } = await queueOutbound(
          t.db,
          { userId: null, staffId: null, requestId: newId() },
          {
            conversationId: c.conversationId,
            author: 'ai',
            text: 'We can come by on Monday.',
            draft: { turnId: newId() },
          },
          store,
        );
        const approved = await call('inbox.messages.approveDraft', { messageId });
        expect(approved.status, `${label}: ${JSON.stringify(approved.data)}`).toBe(200);
        const before = sentBodies();
        await runSend(sendContext(messageId));
        if (age === 'inside') {
          expect((await outRow(messageId))?.state, label).toBe('sent');
          expect(sentBodies(), label).toBe(before + 1);
          if (kind !== 'whatsapp') expect(meta.sent().at(-1)?.tag, label).toBeUndefined();
        } else {
          expect(await outRow(messageId), label).toMatchObject({
            state: 'failed',
            error_code: 'inbox_window_closed',
          });
          expect(sentBodies(), label).toBe(before);
        }
      }
    }
  });

  it('a WhatsApp template goes out as a template with its parameters; the record keeps the rendered text', async () => {
    const c = conversationOf('whatsapp', 'after');
    const res = await call('inbox.messages.send', {
      leadId: c.leadId,
      conversationId: c.conversationId,
      template: TEMPLATE,
      commandId: newId(),
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const id = res.data.row.id;
    // No template data in the operational row.
    expect((await outRow(id))?.payload).toBeNull();
    const record = (res.data.row as unknown as { values: Record<string, unknown> }).values;
    const f = t.bindings.inbox_message.fields;
    expect(record[f.body]).toBe(
      'Hi Pat, this is Summit Roofing following up. Reply here to pick up where we left off.',
    );
    expect(record[f.template_name as string]).toBe(TEMPLATE.name);
    expect(record[f.template_language as string]).toBe('en_US');
    expect(JSON.parse(record[f.template_params as string] as string)).toEqual([
      { name: 'first_name', value: 'Pat' },
      { name: 'business_name', value: 'Summit Roofing' },
    ]);
    await runSend(sendContext(id));
    expect((await outRow(id))?.state).toBe('sent');
    expect(wa.sent().at(-1)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      recipient: c.customer,
      type: 'template',
      template: {
        name: TEMPLATE.name,
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', parameter_name: 'first_name', text: 'Pat' },
              { type: 'text', parameter_name: 'business_name', text: 'Summit Roofing' },
            ],
          },
        ],
      },
    });
  });

  it('the window closing between two parts: the next part is not sent, the message fails', async () => {
    const cases = [
      // WhatsApp: open, then past 24 hours.
      { kind: 'whatsapp' as const, author: 'ai' as const, from: 1, to: 25, size: 4096 },
      // Messenger, the AI: open, then past 24 hours.
      { kind: 'messenger' as const, author: 'ai' as const, from: 1, to: 25, size: 2000 },
      // Messenger, a member: tagged at 30 hours, then past 7 days.
      { kind: 'messenger' as const, author: 'member' as const, from: 30, to: 8 * 24, size: 2000 },
      // Instagram: open, then past 24 hours.
      { kind: 'instagram' as const, author: 'member' as const, from: 1, to: 25, size: 1000 },
    ];
    for (const item of cases) {
      const c = await receive(item.kind);
      await lastWrote(c, item.from * HOUR);
      const text = `${'a'.repeat(item.size - 10)} ${'b'.repeat(item.size - 10)}`;
      const queued = await queue(c, item.author, 'text', text);
      if (!('messageId' in queued)) throw new Error('refused');
      sendHooks.afterPart = async (part) => {
        if (part === 0) await lastWrote(c, item.to * HOUR);
      };
      await runSend(sendContext(queued.messageId));
      sendHooks.afterPart = null;
      expect(await outRow(queued.messageId), item.kind).toMatchObject({
        state: 'failed',
        error_code: 'inbox_window_closed',
      });
      // The first part went out inside the window and is kept; the second never left.
      expect(await partCount(queued.messageId), item.kind).toBe(1);
    }
  });

  it('KINB5: no free text reached a customer outside the window', () => {
    process.stdout.write(
      `KINB5 free texts outside the messaging window: ${outside} (inside: ${inside})\n`,
    );
    expect(inside).toBeGreaterThan(0);
    expect(outside).toBe(0);
  });
});
