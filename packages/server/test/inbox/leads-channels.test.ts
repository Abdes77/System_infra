// KPI KINB13 (autobuild/SPEC.md QINB.35; docs/design/part-36.md 13 L2 and L6; step TINB2S11): every
// channel resolves to the lead. People write on three channels of one tenant, each through the way
// it arrives in production, and every message is stored by the ingest (`ingestStaged`, the
// unchanged `resolveLead`):
//   - email: a verified mailbox (TINB2S16's proof left it `active` with its route) read by the
//     poll over the in-memory IMAP of `email/mail-server.ts`; the email channel proves the sender's
//     address;
//   - the website chat: `POST /api/inbox/widget/session` with the name, email and phone the visitor
//     gives, then `POST /api/inbox/widget/messages` (the first message confirms them as keys);
//   - WhatsApp: a signed `POST /api/inbox/hooks/meta` from the person's phone (WhatsApp proves it);
//   - the test channel, staged as its hook stages it: the one channel that proves an address and
//     a phone number together, so it stands for the proven key email and WhatsApp share.
// What a channel proves joins (every order of those three in which each message shares a proven key
// with one before it: one lead, whose `channels` holds the three). What a visitor typed into the
// website chat joins one way only (review repair F-1, docs/DECISIONS.md): the chat is on the lead
// of the person who proved the address before, for the members to see in its timeline
// (`inbox.leads.timeline`, as the tenant's admin), and changes nothing of the lead's record; a
// proven person who writes after the visitor has a lead of their own. Until that repair this suite
// asserted that WhatsApp joined the email's lead through the phone typed into the chat, so whoever
// typed two people's keys made one lead of them. Two people who share no key (one types the other's
// address into the text) never share a lead.
//
// `pnpm test` (and so `pnpm verify`) runs the set with 8 people, one per order with the chat first
// and last; with `INBOX_KPI=1` it runs 30 people, then 300 for the timing (the ingest of every
// message, timed one by one). Each round prints `KINB13 ...`; there is no time target, only the
// count: every person one lead.
import { performance } from 'node:perf_hooks';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import type { EmailChannelSettings } from '../../src/inbox/email/config.ts';
import { setMailTransportForTests } from '../../src/inbox/email/mailbox.ts';
import { INBOX_EMAIL_POLL_JOB, pollEmail } from '../../src/inbox/email/poll.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { metaSignature } from '../../src/inbox/meta/signature.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import { INBOX_META_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { IMAP_HOST, MAIL_PASSWORD, rawEmail, SMTP_HOST } from './email/fixtures.ts';
import { createFakeMailTransport, type FakeMailTransport } from './email/mail-server.ts';
import {
  addChannel,
  addVerifiedEmailChannel,
  grantFeatures,
  type InboxTenant,
  jobContext,
  type MetaChannel,
  metaChannel,
  releaseFixtureRoutes,
  rows,
  testMessage,
  unique,
  uniqueGraphId,
} from './support.ts';
import { inboundMessage as whatsappMessage } from './whatsapp/fixtures.ts';
import {
  address,
  postMessages,
  postSession,
  releaseWidgetRoutes,
  SITE,
  type WidgetChannel,
  widgetChannel,
} from './widget/http-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.INBOX_KPI === '1';
/** The people of each round of the set; the last round is the timed one. */
const ROUNDS = FULL ? [30, 300] : [8];
const run = newId().replaceAll('-', '').slice(-8);
const APP_SECRET = `kinb13-app-secret-${newId()}`;
const savedSecret = process.env.META_APP_SECRET;
const UUID = /^[0-9a-f-]{36}$/;
/** US area codes the phone numbers are made in (100 numbers each, 555-0100 to 555-0199). */
const AREAS = ['512', '415', '312', '617', '206', '303', '404', '702', '919', '614'];

/** The orders in which each proven message shares a proven key with one before it. */
const ORDERS = [
  ['email', 'test', 'whatsapp'],
  ['whatsapp', 'test', 'email'],
  ['test', 'email', 'whatsapp'],
  ['test', 'whatsapp', 'email'],
] as const;

interface ChannelsTenant extends InboxTenant {
  ws: Workspace;
  test: StageChannel;
  mailbox: { id: string; address: string };
  widget: WidgetChannel;
  whatsapp: MetaChannel;
}

let app: TestApp;
let t: ChannelsTenant;
let fake: FakeMailTransport;
/** People made so far in this file: each gets keys no other person has. */
let people = 0;

/** A person: their own email address, phone (E.164) and name. */
function person(): { n: number; name: string; email: string; phone: string } {
  const n = people;
  people += 1;
  const area = AREAS[Math.floor(n / 100) % AREAS.length] as string;
  return {
    n,
    name: `Person ${n} ${run}`,
    email: `person${n}.${run}@kinb13.example.test`,
    phone: `+1${area}555${String(100 + (n % 100)).padStart(4, '0')}`,
  };
}
type Person = ReturnType<typeof person>;

/** The job context of a scheduled run of `inbox.email.poll`. */
function pollContext(): JobContext {
  const runId = newId();
  return {
    job: INBOX_EMAIL_POLL_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${runId}` },
    idempotencyKey: `${INBOX_EMAIL_POLL_JOB}:${t.tenantId}:${runId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** Polls the mailbox until a run leaves nothing waiting. */
async function pollUntilDone(): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (!(await pollEmail(pollContext()))) return;
  }
  throw new Error('the poll still had mail waiting');
}

/** Ingests the staged messages, one by one in the order they were staged; their times in ms. */
async function ingestAll(): Promise<number[]> {
  const staged = await rows<{ message_id: string }>(
    t,
    `select message_id::text from tenant.inbox_messages
      where tenant_id = $1::uuid and direction = 'in' and state = 'staged'
      order by received_at, message_id`,
  );
  const times: number[] = [];
  for (const { message_id: id } of staged) {
    const started = performance.now();
    await ingestStaged(jobContext(t, id));
    times.push(performance.now() - started);
  }
  return times;
}

/** The person writes by email; answers the message's provider id. */
function byEmail(p: Person, text = `Hello from ${p.name} by email`): string {
  const messageId = `<kinb13-${run}-${p.n}-${unique('m')}@example.com>`;
  const uid = (fake.folder.messages.at(-1)?.uid ?? 0) + 1;
  fake.folder.messages.push({
    uid,
    raw: rawEmail({
      from: `"${p.name}" <${p.email}>`,
      to: t.mailbox.address,
      messageId,
      subject: `Roof of ${p.name}`,
      text,
    }),
  });
  return messageId;
}

/** The person starts a website chat giving `details` and writes `text`; answers the message id. */
async function byWidget(
  details: { name?: string; email?: string; phone?: string },
  text: string,
): Promise<string> {
  const ip = address();
  const session = await postSession(app, t.ws.host, { key: t.widget.key, ...details }, { ip });
  expect(session.status, await session.clone().text()).toBe(200);
  const { token } = (await session.json()) as { token: string };
  const posted = await postMessages(app, t.ws.host, token, { text }, { ip });
  expect(posted.status, await posted.clone().text()).toBe(200);
  return ((await posted.json()) as { messageId: string }).messageId;
}

/** The person writes on WhatsApp from their phone; answers the provider message id. */
async function byWhatsApp(p: { phone: string; name: string }, text: string): Promise<string> {
  const id = `wamid.kinb13${run}${newId().replaceAll('-', '')}`;
  const body = JSON.stringify(
    whatsappMessage(
      'text',
      { text: { body: text } },
      {
        phoneNumberId: t.whatsapp.externalId,
        id,
        from: p.phone.slice(1),
        fromUserId: null,
        name: p.name,
      },
    ),
  );
  const res = await app.fetch(
    new Request(`https://app.erp.test${INBOX_META_HOOK_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': metaSignature(APP_SECRET, body),
      },
      body,
    }),
  );
  expect(res.status).toBe(200);
  return id;
}

/** The person writes on the test channel, which proves their address and their phone; the message id. */
async function byTest(p: Person): Promise<string> {
  const { name, email, phone } = p;
  const message = testMessage({ name, email, phone, text: `Hello from ${name}` });
  return (await stageInbound(t.db, t.test, message)).messageId;
}

/** The lead of each stored message (by message id or provider id), through its thread. */
async function leadsOf(ids: { messageIds?: string[]; externalIds?: string[] }) {
  return rows<{ key: string; mid: string; lead_id: string; state: string; channel: string }>(
    t,
    `select coalesce(m.external_id, m.message_id::text) as key, m.message_id::text as mid,
            i.lead_id::text, m.state, c.kind as channel
       from tenant.inbox_messages m
       join tenant.inbox_channels c on c.tenant_id = m.tenant_id and c.id = m.channel_id
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.direction = 'in'
        and (m.message_id = any($2::uuid[]) or m.external_id = any($3::text[]))`,
    [ids.messageIds ?? [], ids.externalIds ?? []],
  );
}

/** The `channels` of each lead, read through the inbox's store. */
async function channelsOf(leadIds: string[]): Promise<Map<string, string[]>> {
  const { store } = await inboxRecords(t.tenantId);
  // The store reads at most 100 ids at a time.
  const records = [];
  for (let i = 0; i < leadIds.length; i += 100) {
    records.push(...(await store.getMany(t.bindings.lead.typeId, leadIds.slice(i, i + 100))));
  }
  const field = t.bindings.lead.fields.channels;
  return new Map(
    records.map((r) => [r.id, [...((r.values[field] as string[] | null) ?? [])].sort()]),
  );
}

beforeAll(async () => {
  process.env.META_APP_SECRET = APP_SECRET;
  fake = createFakeMailTransport();
  setMailTransportForTests(fake);
  app = testApp();
  const ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.email', 'inbox.widget', 'inbox.whatsapp']);
  const bound = await answer(app.as(ws.members.admin.session, ws.host).call('inbox.settings.bind'));
  expect(bound.status, JSON.stringify(bound.data)).toBe(200);
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  const base: InboxTenant = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
  const settings: EmailChannelSettings = {
    imap: { host: IMAP_HOST, port: 993, username: 'desk' },
    smtp: { host: SMTP_HOST, port: 587, username: 'desk' },
    fromName: null,
    folder: 'INBOX',
  };
  const mailboxAddress = `office-${run}@kinb13-roofing.example.test`;
  const mailboxId = await addVerifiedEmailChannel(base, {
    address: mailboxAddress,
    settings,
    password: MAIL_PASSWORD,
  });
  const widget = await widgetChannel(base, { origins: [SITE] });
  const whatsapp = await metaChannel(base, 'whatsapp', { externalId: uniqueGraphId() });
  const test = await addChannel(base, 'test');
  t = { ...base, ws, test, mailbox: { id: mailboxId, address: mailboxAddress }, widget, whatsapp };
  // The poll's first run places the cursor at the mailbox's next message.
  await pollUntilDone();
}, 120_000);

afterAll(async () => {
  setMailTransportForTests(null);
  await releaseFixtureRoutes();
  await releaseWidgetRoutes();
  if (savedSecret === undefined) delete process.env.META_APP_SECRET;
  else process.env.META_APP_SECRET = savedSecret;
}, 60_000);

describe('KINB13: every channel resolves to the lead', () => {
  it('one person by email, then in the widget giving that email and a phone: one lead, two conversations; WhatsApp from the typed phone is a lead of its own', async () => {
    const p = person();
    const email = byEmail(p);
    await pollUntilDone();
    await ingestAll();
    const widget = await byWidget(
      { name: p.name, email: p.email, phone: p.phone },
      'Hello from the website',
    );
    await ingestAll();
    const whatsapp = await byWhatsApp(p, 'Hello on WhatsApp');
    await ingestAll();

    const found = await leadsOf({ messageIds: [widget], externalIds: [email, whatsapp] });
    expect(found.map((f) => f.state)).toEqual(['stored', 'stored', 'stored']);
    const leadOf = Object.fromEntries(found.map((f) => [f.channel, f.lead_id]));
    const leadId = leadOf.email as string;
    expect(leadOf.widget).toBe(leadId);
    expect(leadOf.whatsapp).not.toBe(leadId);
    const channels = await channelsOf([leadId, leadOf.whatsapp as string]);
    expect(channels.get(leadId)).toEqual(['email']);
    expect(channels.get(leadOf.whatsapp as string)).toEqual(['whatsapp']);

    const timeline = await answer<{ items: { conversationId: string; channel: string | null }[] }>(
      app.as(t.ws.members.admin.session, t.ws.host).call('inbox.leads.timeline', { leadId }),
    );
    expect(timeline.status, JSON.stringify(timeline.data)).toBe(200);
    const conversations = new Map(
      timeline.data.items.map((i) => [i.conversationId, i.channel] as const),
    );
    expect(conversations.size).toBe(2);
    expect(new Set(conversations.values())).toEqual(new Set(['email', 'widget']));
  }, 60_000);

  it('two people who share no proven key never share a lead, whatever one types', async () => {
    const x = person();
    const y = person();
    const z = person();
    // X writes by email. Y, in the widget, gives keys of their own and types X's address and
    // phone into the text. Z, on WhatsApp, writes X's address in the text too.
    const ofX = byEmail(x);
    await pollUntilDone();
    await ingestAll();
    const ofY = await byWidget(
      { name: y.name, email: y.email, phone: y.phone },
      `Please write to ${x.email} or call ${x.phone}`,
    );
    const ofZ = await byWhatsApp(z, `My neighbour is ${x.email}`);
    await ingestAll();
    const found = await leadsOf({ messageIds: [ofY], externalIds: [ofX, ofZ] });
    expect(found).toHaveLength(3);
    expect(new Set(found.map((f) => f.lead_id)).size).toBe(3);
  }, 60_000);

  it(
    `a set of people on email, WhatsApp and the test channel with proven shared keys, in every order that shares them, and in the widget: each ends with one lead (${ROUNDS.join(', then ')} people)`,
    async () => {
      for (const size of ROUNDS) {
        const set = Array.from({ length: size }, () => person());
        const orderOf = (i: number) => ORDERS[i % ORDERS.length] as (typeof ORDERS)[number];
        /** Whether the person's website chat comes before or after their proven messages. */
        const chatFirst = (i: number) => Math.floor(i / ORDERS.length) % 2 === 0;
        const started = performance.now();
        const proven = set.map((): string[] => []);
        const chats: string[] = [];
        const times: number[] = [];
        const chat = async (first: boolean) => {
          for (const [i, p] of set.entries()) {
            if (chatFirst(i) !== first) continue;
            const { name, email, phone } = p;
            chats[i] = await byWidget({ name, email, phone }, `Website ${name}`);
          }
          times.push(...(await ingestAll()));
        };
        await chat(true);
        for (const step of [0, 1, 2] as const) {
          for (const [i, p] of set.entries()) {
            const kind = orderOf(i)[step];
            if (kind === 'email') proven[i]?.push(byEmail(p));
            else if (kind === 'test') proven[i]?.push(await byTest(p));
            else proven[i]?.push(await byWhatsApp(p, `WhatsApp ${p.name}`));
          }
          await pollUntilDone();
          times.push(...(await ingestAll()));
        }
        await chat(false);
        const totalMs = performance.now() - started;

        const ids = proven.flat();
        const found = await leadsOf({
          messageIds: [...chats, ...ids.filter((id) => UUID.test(id))],
          externalIds: ids.filter((id) => !UUID.test(id)),
        });
        const byPerson = set.map((_, i) => {
          const mine = found.filter((f) => proven[i]?.some((id) => id === f.key || id === f.mid));
          const visitor = found.find((f) => f.mid === chats[i])?.lead_id;
          return { mine, visitor, leads: new Set(mine.map((f) => f.lead_id)) };
        });
        const stored = found.filter((f) => f.state === 'stored').length;
        const oneLead = byPerson.filter((b) => b.mine.length === 3 && b.leads.size === 1);
        const leadIds = oneLead.map((b) => [...b.leads][0] as string);
        const channels = await channelsOf(leadIds);
        const allThree = leadIds.filter(
          (id) => channels.get(id)?.join(',') === 'email,test,whatsapp',
        );
        const distinct = new Set(leadIds).size;
        // The chat is on the person's lead when they had proven the address before, only then.
        const asDecided = byPerson.filter(
          (b, i) => b.visitor !== undefined && b.leads.has(b.visitor) === !chatFirst(i),
        );
        times.sort((a, b) => a - b);
        const p95 = times[Math.max(0, Math.ceil(times.length * 0.95) - 1)] ?? Number.NaN;
        const line =
          `KINB13 people=${size} messages=${found.length}/${size * 4} stored=${stored} ` +
          `one_lead=${oneLead.length}/${size} three_channels=${allThree.length}/${size} ` +
          `distinct_leads=${distinct} typed_as_decided=${asDecided.length}/${size} ` +
          `ingest_p95_ms=${p95.toFixed(1)} total_s=${(totalMs / 1000).toFixed(1)}` +
          `${size === ROUNDS.at(-1) && FULL ? ' (timed round)' : ''}`;
        // Written past the reporter's silence for passing tests, so every run shows the reading.
        process.stdout.write(`${line}\n`);
        expect(found).toHaveLength(size * 4);
        expect(stored).toBe(size * 4);
        expect(oneLead).toHaveLength(size);
        expect(allThree).toHaveLength(size);
        // Nobody shares a lead with another person of the set.
        expect(distinct).toBe(size);
        expect(asDecided).toHaveLength(size);
      }
    },
    FULL ? 1_200_000 : 60_000,
  );
});
