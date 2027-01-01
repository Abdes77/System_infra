// What a lead keeps of emails whose sender nobody proved, and what the members are told of them
// (TINB4S08d; docs/ARCHITECTURE.md, "What an email's sender proves"). A contact form (a no-reply From,
// the visitor in Reply-To) proves nobody, and is how most new customers write first: its facts stay on
// the lead, marked, until the visitor or a member says otherwise. As in `forged-sender.test.ts` every
// email is raw MIME, taken in by the poll of its mailbox and stored by the real ingest; what a member
// sees is what the API answers; the model is a mock that knows each case by a word in its messages.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../../src/adapters/model.ts';
import { publishedSchema } from '../../../src/binding/by-keys.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { decideTurn, readContext } from '../../../src/inbox/ai/reply/generate.ts';
import { parseAiSettings } from '../../../src/inbox/ai/settings.ts';
import { bindInbox } from '../../../src/inbox/binding.ts';
import type { ChannelKind, NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { setMailTransportForTests } from '../../../src/inbox/email/mailbox.ts';
import { INBOX_EMAIL_POLL_JOB, pollEmail } from '../../../src/inbox/email/poll.ts';
import { INBOX_MESSAGE_STORED, ingestHooks, ingestStaged } from '../../../src/inbox/ingest.ts';
import { leadIsTheirs, leadProof, unheardMail } from '../../../src/inbox/lead-scope.ts';
import { leadAssessment } from '../../../src/inbox/leads/api.ts';
import { assessLead } from '../../../src/inbox/leads/assess/assess.ts';
import { bindLeads, type LeadBinding, type LeadMap } from '../../../src/inbox/leads/binding.ts';
import type { LeadFact } from '../../../src/inbox/leads/contract.ts';
import { ASSESS_EVERY_SECONDS, assessAsked } from '../../../src/inbox/leads/job.ts';
import { mergeSuggested } from '../../../src/inbox/leads/jobs.ts';
import {
  INBOX_LEADS_ASSESS_JOB,
  INBOX_LEADS_MERGE_JOB,
  suggestMerge,
  toUnverified,
} from '../../../src/inbox/leads/match.ts';
import { mergeHooks, startMerge } from '../../../src/inbox/leads/merge.ts';
import { parseLeadSettings } from '../../../src/inbox/leads/settings.ts';
import { unconfirmedFields } from '../../../src/inbox/leads/unconfirmed.ts';
import { writeAssessment, writeHooks } from '../../../src/inbox/leads/write.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { bindSchedule } from '../../../src/schedule/binding.ts';
import { draftOf } from '../../../src/schedule/calendars/sync.ts';
import { scheduleRecords } from '../../../src/schedule/records.ts';
import { testApp } from '../../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  objectOf,
  type Workspace,
} from '../../procedures/support.ts';
import { holdsOf, setRules, testRules } from '../../schedule/support.ts';
import { callTools, say } from '../ai/conversations.ts';
import { IMAP_HOST, INBOX, MAIL_PASSWORD, rawEmail, SMTP_HOST } from '../email/fixtures.ts';
import { createFakeMailTransport, type FakeMailTransport } from '../email/mail-server.ts';
import {
  addChannel,
  addVerifiedEmailChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  releaseFixtureRoutes,
  rows,
  testMessage,
  unique,
} from '../support.ts';

// No case changes the published configuration, which every job reads and checks anew: read once here.
vi.mock('../../../src/binding/by-keys.ts', async (original) => {
  const real = await original<typeof import('../../../src/binding/by-keys.ts')>();
  const read = new Map<string, ReturnType<typeof real.publishedSchema>>();
  return {
    ...real,
    publishedSchema: (tenantId: string) => {
      const schema = read.get(tenantId) ?? real.publishedSchema(tenantId);
      read.set(tenantId, schema);
      return schema;
    },
  };
});

const GOOGLE = 'imap.gmail.com';
const system = { userId: null, staffId: null, requestId: 'unconfirmed-facts-test' };
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const LEAD = objectOf('record_type', 'lead').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const field = (key: string) => objectOf('field', key, LEAD).id;
/** Reads and updates every lead, and never sees its budget nor its phone number. */
const BLIND_ROLE = '0190f300-0000-7000-8000-000000036935';

let ws: Workspace;
let t: InboxTenant;
let lead: LeadBinding;
let chat: StageChannel;
let schedule: Awaited<ReturnType<typeof bindSchedule>>;
const boxes: Record<string, { fake: FakeMailTransport; channelId: string }> = {};
const app = testApp();

/** What the model answers, by a word of the messages it reads. */
const scripts = new Map<string, (prompt: string) => ReturnType<typeof say>>();

beforeAll(async () => {
  const blind = {
    id: BLIND_ROLE,
    kind: 'role',
    key: 'x_inbox_blind_test',
    rev: 1,
    body: {
      name: { en: 'Sees no budget' },
      grants: {},
      rules: {
        [LEAD]: {
          read: { allow: true },
          fields: { [field('budget')]: 'hidden', [field('phone')]: 'hidden' },
        },
        [MESSAGE]: { read: { allow: true } },
      },
    },
  } as never;
  ws = await crmWorkspace('standard', [blind]);
  const { tenantId, db } = ws;
  await grantFeatures(tenantId, [
    'inbox.core',
    'inbox.email',
    'inbox.ai.leads',
    'inbox.ai.reply',
    'schedule.core',
  ]);
  // The cases run beside each other, more than one tenant's plan allows.
  await withConn('migrator', 'platform', (c) =>
    c.query('update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid', [
      tenantId,
      JSON.stringify({ 'db.concurrent': 50 }),
    ]),
  );
  const schema = await publishedSchema(tenantId);
  t = { tenantId, db, schema, bindings: await bindInbox(db, system, schema) };
  lead = await bindLeads(db, system, schema, leadMap);
  schedule = await bindSchedule(db, system, schema);
  await setRules({ tenantId, db, schema, bindings: schedule }, testRules({ timeZone: 'UTC' }));
  await setUserRoles(db, system, ws.mover.userId, [BLIND_ROLE]);
  chat = await addChannel(t, 'test');

  const byAddress = new Map<string, FakeMailTransport>();
  const boxOf = (username: string) => byAddress.get(username) as FakeMailTransport;
  setMailTransportForTests({
    openMailbox: (server, login) => boxOf(login.username).openMailbox(server, login),
    openSmtp: (server, login) => boxOf(login.username).openSmtp(server, login),
    checkSmtp: (server, login) => boxOf(login.username).checkSmtp(server, login),
  });
  for (const host of [GOOGLE, IMAP_HOST]) {
    const address = `${unique('office-')}@${INBOX.split('@')[1]}`;
    const fake = createFakeMailTransport();
    byAddress.set(address, fake);
    const channelId = await addVerifiedEmailChannel(t, {
      address,
      settings: {
        imap: { host, port: 993, username: address },
        smtp: { host: SMTP_HOST, port: 587, username: address },
        fromName: null,
        folder: 'INBOX',
      },
      password: MAIL_PASSWORD,
    });
    boxes[host] = { fake, channelId };
  }
  await poll(); // places the cursors
  writeHooks.afterStep = cutOff;
  ingestHooks.afterStep = cutOff;
  mergeHooks.afterWrite = cutOff;
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const read = JSON.stringify(prompt);
      const [, script] = [...scripts].find(([word]) => read.includes(word)) ?? [];
      if (!script) throw new Error('the model was asked about no case');
      return script(read);
    },
  });
}, 60_000);

const defaultRuntime = inboxModelHooks.runtime;
afterAll(async () => {
  modelHooks.languageModel = null;
  writeHooks.afterStep = null;
  ingestHooks.afterStep = null;
  mergeHooks.afterWrite = null;
  setMailTransportForTests(null);
  inboxModelHooks.runtime = defaultRuntime;
  await releaseFixtureRoutes();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
}, 30_000);

// ---------- mail ----------

/** The record or message whose next run is cut off, and after which step; each once. */
const cuts = new Map<string, string>();
const cutOff = (step: string | number, id: string) => {
  if (cuts.get(id) !== String(step)) return;
  cuts.delete(id);
  throw new Error('cut off');
};

function contextOf(job: string, topic?: string, payload: Json = {}, attempt = 1): JobContext {
  const id = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    ...(topic ? { event: { id, topic, payload, createdAt: new Date() } } : {}),
    idempotencyKey: `${job}:${id}`,
    commit: async (change) => {
      cutOff('end', String(change.object.id));
      return commitChange(t.db, change);
    },
  };
}
const poll = async () => {
  while (await pollEmail(contextOf(INBOX_EMAIL_POLL_JOB))) {
    // More is waiting.
  }
};

interface Mail {
  from: string;
  text: string;
  replyTo?: string;
  inReplyTo?: string;
  results?: readonly string[];
  host?: string;
}
interface Written {
  messageId: string;
  externalId: string;
  conversationId: string;
  leadId: string;
}
const domainOf = (address: string) => address.split('@')[1] as string;
/** What the server of a Google mailbox writes on a message from `domain`. */
const says = (dmarc: string, domain: string) =>
  `mx.google.com; spf=pass smtp.mailfrom=x@${domain}; dmarc=${dmarc} (p=NONE) header.from=${domain}`;

/** One poll at a time, which takes in every mail that has arrived by then: each costs time. */
let polling: Promise<void> = Promise.resolve();
let next: Promise<void> | null = null;
async function polled(mail: Mail): Promise<{ messageId: string; externalId: string }> {
  const { results = [], host = GOOGLE, ...rest } = mail;
  const box = boxes[host] as { fake: FakeMailTransport; channelId: string };
  const externalId = `<${unique('m')}${newId()}@mail.test>`;
  const top = results.map((r) => `Authentication-Results: ${r}\r\n`).join('');
  const raw = top + rawEmail({ ...rest, messageId: externalId, date: new Date().toUTCString() });
  if (!next) {
    next = polling.then(async () => {
      // What the other cases send at this moment comes with it.
      await new Promise((resolve) => setTimeout(resolve, 15));
      next = null;
      for (const put of arriving.splice(0)) put();
      return poll();
    });
    polling = next.catch(() => {});
  }
  const { messages } = box.fake.folder;
  arriving.push(() => messages.push({ uid: (messages.at(-1)?.uid ?? 0) + 1, raw }));
  await next;
  const [row] = await rows<{ message_id: string }>(
    t,
    `select message_id from tenant.inbox_messages
      where tenant_id = $1::uuid and channel_id = $2::uuid and external_id = $3`,
    [box.channelId, externalId],
  );
  return { messageId: row?.message_id as string, externalId };
}
/** The mails that wait for the next poll. */
const arriving: (() => unknown)[] = [];
const ingest = (messageId: string) =>
  ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
/** Where a message is stored: its conversation, and the lead of its own writer. */
async function placeOf(messageId: string, externalId: string): Promise<Written> {
  const [row] = await rows<{ conversation_id: string; lead_id: string }>(
    t,
    `select m.conversation_id, i.lead_id from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!row) throw new Error('the message is not stored');
  return { messageId, externalId, conversationId: row.conversation_id, leadId: row.lead_id };
}
async function receive(mail: Mail): Promise<Written> {
  const { messageId, externalId } = await polled(mail);
  await ingest(messageId);
  return placeOf(messageId, externalId);
}
/** A message of the test channel, whose sender fields the channel verifies. */
async function onChat(input: MessageInput): Promise<Written> {
  const message = { ...testMessage(input), channel: 'test' as ChannelKind } as NormalizedInbound;
  const { messageId } = await stageInbound(t.db, chat, message);
  await ingest(messageId);
  return placeOf(messageId, message.externalMessageId);
}

// ---------- a case: V, a word that is in every message of it, and what the model finds there ----------

type Fact = [key: string, value: string, quote?: string];
const found = (facts: readonly Fact[]) =>
  callTools({
    name: 'record_lead_facts',
    input: {
      facts: facts.map(([key, value, quote]) => ({
        key,
        value,
        confidence: 1,
        quote: quote ?? value,
      })),
    },
  });
function newCase() {
  const word = unique('CASE').toUpperCase();
  const v = `${unique('vera')}@${unique('home-')}.test`;
  const text = (words: string) => `${word}. ${words}`;
  return {
    v,
    /** A contact form in the name of V. */
    form: (words: string, name = 'Vic Form <'): Promise<Written> =>
      receive({
        from: 'Website <no-reply@forms.test>',
        replyTo: name ? `${name}${v}>` : v,
        results: [says('pass', 'forms.test')],
        text: text(words),
      }),
    /** An email V is proven to have sent. */
    proven: (words: string, name = ''): Promise<Written> =>
      receive({
        from: name ? `${name} <${v}>` : v,
        results: [says('pass', domainOf(v))],
        text: text(words),
      }),
    text,
    /** The assessment `m` asks for, a minute after the one before, in which the model finds `facts`. */
    assess: async (m: Written, facts: readonly Fact[], attempt = 1) => {
      scripts.set(word, () => found(facts));
      await aMinuteLater(m.leadId);
      return assessAsked(
        contextOf(
          INBOX_LEADS_ASSESS_JOB,
          INBOX_MESSAGE_STORED,
          { conversationId: m.conversationId, messageId: m.messageId, direction: 'in' },
          attempt,
        ),
      );
    },
    script: (next: (prompt: string) => ReturnType<typeof say>) => scripts.set(word, next),
  };
}
const aMinuteLater = (leadId: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_lead_assessments
          set last_run_at = last_run_at - make_interval(secs => $3)
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, leadId, ASSESS_EVERY_SECONDS],
    ),
  );
const FORM = 'I need roof repair at 12 Main St, Austin 78701. My budget is $5,000.';
const FORM_FACTS: Fact[] = [
  ['address', '12 Main St, Austin 78701'],
  ['service', 'roof repair'],
  ['budget', '5000', 'My budget is $5,000'],
];
const PHONE = '+1 512 555 0142';
const usd = (amount: number) => ({ amount: amount * 100, currency: 'USD' });

// ---------- what the members see, and do ----------

interface Assessment {
  values: Record<string, unknown>;
  unconfirmed: string[];
}
const call = async <T>(path: string, input: unknown, as: Member = ws.members.admin): Promise<T> => {
  const res = await answer<T>(app.as(as.session, ws.host).call(path, input));
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
/** What the lead's assessment says: to the member `as` by the API, else to one who sees every field. */
const seen = async (leadId: string, as?: Member) => {
  const { values, unconfirmed } = as
    ? await call<Assessment>('inbox.leads.assessment.get', { leadId }, as)
    : await answered(leadId);
  return { values, unconfirmed: [...unconfirmed].sort() };
};
/** The inbox's own store, as its jobs open it; the published schema is read once. */
const ownRecords = () => inboxRecords(t.tenantId, { schemaOf: async () => t.schema });
async function answered(leadId: string): Promise<Assessment> {
  const { store, bindings } = await ownRecords();
  return leadAssessment({ db: t.db, store, actor: system }, bindings, leadId);
}
async function recordOf(leadId: string) {
  const { store } = await ownRecords();
  return store.get(lead.typeId, leadId) as Promise<
    NonNullable<Awaited<ReturnType<typeof store.get>>>
  >;
}
const statusOf = async (leadId: string) => (await recordOf(leadId)).values[lead.statusFieldId];
type FactKey = 'name' | 'phone' | 'budget' | 'service' | 'address';
/** A member's edit of one fact; null clears it. */
const edits = async (leadId: string, key: FactKey, value: unknown) => {
  const { version } = await recordOf(leadId);
  await call('records.update', {
    typeId: lead.typeId,
    id: leadId,
    expectedVersion: version,
    values: { [lead.fields[key] as string]: value },
  });
};
const keysSaid = async (leadId: string) =>
  (
    await rows<{ value: string }>(
      t,
      `select value from tenant.inbox_identity_keys
        where tenant_id = $1::uuid and lead_id = $2::uuid and source = 'conversation'`,
      [leadId],
    )
  ).map((k) => k.value);
const suggestionsOf = (leadId: string) =>
  rows<{ id: string; reason: string; state: string }>(
    t,
    `select id, reason, state from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and $2::uuid in (lead_id, other_lead_id)`,
    [leadId],
  );

describe.concurrent('a contact form, and then the visitor with a proven email', () => {
  it('marks what the form said, and the address and name nobody proved', async () => {
    const c = newCase();
    const form = await c.form(FORM);
    await c.assess(form, FORM_FACTS);
    const { values, unconfirmed } = await seen(form.leadId, ws.members.admin);
    expect(values).toMatchObject({ name: 'Vic Form', email: c.v, budget: usd(5000) });
    expect(unconfirmed).toEqual(['address', 'budget', 'email', 'name', 'service']);
  });

  it('keeps what the answer does not speak of, marked; score, status and what is missing are of the proven words', async () => {
    const [c, d] = [newCase(), newCase()];
    const form = await c.form(`${FORM} I need it as soon as possible.`);
    await c.assess(form, [...FORM_FACTS, ['urgency', 'high', 'as soon as possible']]);
    expect(await statusOf(form.leadId)).toBe('qualified');
    const [mine, alone] = await Promise.all([
      c.proven('Do you clean gutters too?'),
      d.proven('Do you clean gutters too?'),
    ]);
    expect(mine.leadId).toBe(form.leadId);
    const facts: Fact[] = [['service', 'clean gutters']];
    await Promise.all([c.assess(mine, facts), d.assess(alone, facts)]);
    const { values, unconfirmed } = await seen(form.leadId);
    expect(values).toMatchObject({
      name: 'Vic Form',
      email: c.v,
      service: 'clean gutters',
      budget: usd(5000),
      address: '12 Main St, Austin 78701',
      urgency: 'high',
    });
    expect(unconfirmed).toEqual(['address', 'budget', 'name', 'urgency']);
    expect(await statusOf(form.leadId)).toBe('new');
    // As if no form had ever come.
    const without = await seen(alone.leadId);
    for (const key of ['score', 'qualified', 'missing', 'reasons'])
      expect(values[key], key).toEqual(without.values[key]);
    expect(String(values.missing)).toContain(inboxText('lead.assess.fact.address'));
    expect(without.unconfirmed).toEqual([]);

    // A later run says nothing new: the marks stay as they are.
    await c.assess(mine, facts);
    expect((await seen(form.leadId)).unconfirmed).toEqual(['address', 'budget', 'name', 'urgency']);
  });

  it.each([
    ['another', '7000', 'about $7,000', 7000],
    ['the same', '5000', 'about $5,000', 5000],
  ])(
    'the proven answer names %s budget: it stands there, confirmed',
    async (_, value, quote, amount) => {
      const c = newCase();
      const form = await c.form(FORM);
      await c.assess(form, FORM_FACTS);
      await c.assess(await c.proven(`I can spend ${quote}.`), [['budget', value, quote]]);
      const { values, unconfirmed } = await seen(form.leadId);
      expect(values.budget).toEqual(usd(amount));
      expect(unconfirmed).toEqual(['address', 'name', 'service']);
    },
  );

  it('the proven answer repeats every fact and nothing else changes: all are confirmed', async () => {
    const c = newCase();
    const form = await c.form(FORM);
    await c.assess(form, FORM_FACTS);
    const mine = await c.proven(FORM);
    await c.assess(mine, FORM_FACTS);
    await c.assess(mine, FORM_FACTS);
    expect((await seen(form.leadId)).unconfirmed).toEqual(['name']);
  });

  it('a value a member sets or clears, before or after, is theirs and is not marked, also when they put the old one back', async () => {
    const c = newCase();
    const form = await c.form(FORM);
    await edits(form.leadId, 'budget', usd(900));
    await c.assess(form, FORM_FACTS);
    expect(await seen(form.leadId)).toMatchObject({
      values: { budget: usd(900) },
      unconfirmed: ['address', 'email', 'name', 'service'],
    });
    await edits(form.leadId, 'service', 'New roof');
    await edits(form.leadId, 'address', null);
    await edits(form.leadId, 'name', 'Victor');
    await edits(form.leadId, 'name', 'Vic Form');
    // At once, before any other assessment.
    expect((await seen(form.leadId)).unconfirmed).toEqual(['email']);
    const mine = await c.proven(
      'My budget is $8,000 for gutters at 9 Elm St, as soon as possible.',
      'Vic Real',
    );
    await c.assess(mine, [
      ['budget', '8000', 'My budget is $8,000'],
      ['service', 'gutters'],
      ['address', '9 Elm St'],
      ['urgency', 'high', 'as soon as possible'],
    ]);
    const { values, unconfirmed } = await seen(form.leadId);
    expect(values).toMatchObject({
      budget: usd(900),
      service: 'New roof',
      name: 'Vic Form',
      urgency: 'high',
    });
    expect(values.address).toBeUndefined();
    expect(unconfirmed).toEqual([]);
  });

  it('does not name a field that is hidden from the caller', async () => {
    const c = newCase();
    const form = await c.form(`${FORM} Call me at ${PHONE}.`);
    await c.assess(form, [...FORM_FACTS, ['phone', '+15125550142', PHONE]]);
    expect((await seen(form.leadId, ws.members.admin)).unconfirmed).toEqual([
      'address',
      'budget',
      'email',
      'name',
      'phone',
      'service',
    ]);
    const blind = await seen(form.leadId, ws.mover);
    expect(blind.values).not.toHaveProperty('budget');
    expect(blind.unconfirmed).toEqual(['address', 'email', 'name', 'service']);
  });
});

describe.concurrent('the order of trust', () => {
  it('a fact of an unproven email writes over none that has no mark, and over a marked one', async () => {
    const c = newCase();
    const { leadId } = await c.form('Hello.');
    const records = await ownRecords();
    const says = (budget: number, service: string, unproven: boolean) => {
      const facts: LeadFact[] = [
        {
          key: 'budget',
          value: { amountMinor: budget * 100, currency: 'USD' },
          confidence: 1,
          quote: 'budget',
        },
        { key: 'service', value: service, confidence: 1, quote: 'service' },
      ];
      const assessment = assessLead({ facts, settings: parseLeadSettings({}) });
      const options = { contactFacts: true, unproven };
      return writeAssessment(t.db, records, lead, leadId, assessment, options);
    };
    await says(1000, 'Roof', true);
    await says(2000, 'Gutters', true);
    expect(await seen(leadId)).toMatchObject({
      values: { budget: usd(2000), service: 'Gutters' },
      unconfirmed: ['budget', 'email', 'name', 'service'],
    });
    const before = await recordOf(leadId);
    await says(3000, 'Gutters', false);
    // Who read the lead before that is not told that the old budget is confirmed.
    const { budget, service } = lead.fields;
    const asked = { budget: budget as string, service: service as string };
    expect([...(await unconfirmedFields(t.db, records.store, before, asked))]).toEqual([budget]);
    await says(4000, 'Shed', true);
    expect(await seen(leadId)).toMatchObject({
      values: { budget: usd(3000), service: 'Gutters' },
      unconfirmed: ['email', 'name'],
    });
  });

  it('proven words also replace a marked fact that a workflow of the company wrote anew', async () => {
    const c = newCase();
    const form = await c.form(FORM);
    await c.assess(form, FORM_FACTS);
    const { store } = await ownRecords();
    const { version } = await recordOf(form.leadId);
    await store.update(lead.typeId, form.leadId, {
      expectedVersion: version,
      values: { [lead.fields.service as string]: 'ROOF REPAIR' },
    });
    expect((await seen(form.leadId)).unconfirmed).toContain('service');
    await c.assess(await c.proven('Please clean gutters.'), [['service', 'clean gutters']]);
    expect(await seen(form.leadId)).toMatchObject({
      values: { service: 'clean gutters' },
      unconfirmed: ['address', 'budget', 'name'],
    });
  });

  it('the AI may repeat to a writer nobody proved their own address, not a number they wrote', async () => {
    const c = newCase();
    const form = await c.form(`Call me at ${PHONE}.`);
    await c.assess(form, [['phone', '+15125550142', PHONE]]);
    const context = await readContext(t.db, await ownRecords(), {
      conversationId: form.conversationId,
      channelKind: 'email',
      unanswered: 1,
      settings: parseAiSettings({}),
    });
    expect(context?.leadKeys).toEqual([{ kind: 'email', value: c.v }]);
    expect(context?.lead).toBeNull();
  });
});

describe.concurrent('the name', () => {
  const nameOf = async (leadId: string) => {
    const { values, unconfirmed } = await seen(leadId);
    return [values.name, unconfirmed.includes('name')];
  };

  it('of a proven email takes the place of an unconfirmed one; a forged one changes it neither before nor after', async () => {
    const c = newCase();
    const form = await c.form('Hello.');
    expect(await nameOf(form.leadId)).toEqual(['Vic Form', true]);
    await c.form('Hello again.', 'Rude Name <');
    expect(await nameOf(form.leadId)).toEqual(['Vic Form', true]);
    await c.proven('Now it is me.', 'Vic Real');
    expect(await nameOf(form.leadId)).toEqual(['Vic Real', false]);
    await c.form('And again.', 'Rude Name <');
    expect(await nameOf(form.leadId)).toEqual(['Vic Real', false]);
  });

  it('is confirmed when a proven email says the same', async () => {
    const c = newCase();
    const form = await c.form('Hello.');
    await c.proven('It is me.', 'Vic Form');
    expect(await nameOf(form.leadId)).toEqual(['Vic Form', false]);
  });

  it('stays, marked, when a proven email says none, until its words do', async () => {
    const c = newCase();
    const form = await c.form('Hello.');
    await c.assess(await c.proven('It is me.'), []);
    expect(await nameOf(form.leadId)).toEqual(['Vic Form', true]);
    await c.assess(await c.proven('My name is Vera Quill.'), [['name', 'Vera Quill']]);
    expect(await nameOf(form.leadId)).toEqual(['Vera Quill', false]);
  });

  it('out of the text of a form is kept, marked, where no channel told one', async () => {
    const c = newCase();
    const form = await c.form('My name is Vic Text.', '');
    const nobody = (await recordOf(form.leadId)).values[lead.fields.name as string];
    expect(nobody).toBe(inboxText('lead.unknown'));
    expect((await seen(form.leadId)).unconfirmed).toEqual(['email']);
    await c.assess(form, [['name', 'Vic Text']]);
    expect(await nameOf(form.leadId)).toEqual(['Vic Text', true]);
    await c.assess(await c.proven('It is me.'), []);
    expect(await nameOf(form.leadId)).toEqual(['Vic Text', true]);
    await c.proven('Hello.', 'Vic Real');
    expect(await nameOf(form.leadId)).toEqual(['Vic Real', false]);
  });

  it.each([
    ['V, who gives no name', 'Rude Name', true],
    ['the forger', 'Vic Real', false],
  ])(
    'when a proven and a forged email make the lead at one moment, %s first: %s, marked: %s',
    async (first, name, marked) => {
      const c = newCase();
      const real = first === 'the forger' ? `Vic Real <${c.v}>` : c.v;
      const [proven, forged] = await Promise.all([
        polled({ from: real, text: c.text('Hi.'), results: [says('pass', domainOf(c.v))] }),
        polled({ from: `Rude Name <${c.v}>`, text: c.text('Hi.') }),
      ]);
      const [one, two] = first === 'the forger' ? [forged, proven] : [proven, forged];
      // The first has made the lead's id and not its record when the second is stored.
      cuts.set(one.messageId, '2');
      await expect(ingest(one.messageId)).rejects.toThrow('cut off');
      await ingest(two.messageId);
      await ingest(one.messageId);
      const { leadId } = await placeOf(one.messageId, one.externalId);
      expect(await nameOf(leadId)).toEqual([name, marked]);
    },
  );

  it('of a later unproven email is marked too, also where a member had put the stand-in', async () => {
    const [c, d] = [newCase(), newCase()];
    const [first, form] = await Promise.all([
      c.form('Hello.', ''),
      d.form('Hello.', 'Rude Name <'),
    ]);
    await edits(form.leadId, 'name', inboxText('lead.unknown'));
    expect((await seen(form.leadId)).unconfirmed).toEqual(['email']);
    const [, again] = await Promise.all([
      c.form('Hello again.', 'Vic Later <'),
      d.form('Hello again.', 'Rude Again <'),
    ]);
    expect(await nameOf(first.leadId)).toEqual(['Vic Later', true]);
    await d.assess(again, [['service', 'Hello']]);
    expect(await nameOf(form.leadId)).toEqual(['Rude Again', true]);
  });
});

describe.concurrent('a forged form that says V is no customer and names a number', () => {
  /** The lead of the form, which names the number of somebody with a lead of their own. */
  async function forged(phone: string) {
    const c = newCase();
    const [other, form] = await Promise.all([
      onChat({ from: unique('p'), phone, text: 'Hello.' }),
      c.form(`${FORM} Call me at ${phone}.`, 'Rude Name <'),
    ]);
    await c.assess(form, [...FORM_FACTS, ['phone', phone]]);
    return { c, form, other };
  }
  /** What a turn that answers `mine` is given. */
  const turnOf = async (mine: Written) => {
    const context = await readContext(t.db, await ownRecords(), {
      conversationId: mine.conversationId,
      channelKind: 'email',
      unanswered: 1,
      settings: parseAiSettings({ hours: { afterHoursMode: 'normal' } }),
    });
    if (!context) throw new Error('no context');
    return context;
  };

  it('the mark, the status, the key and the suggestion go; the facts stay, marked', async () => {
    const phone = '+15125551001';
    const { c, form } = await forged(phone);
    const { leadId } = form;
    await aMinuteLater(leadId);
    await assessAsked(
      contextOf(INBOX_LEADS_ASSESS_JOB, `job.${INBOX_LEADS_ASSESS_JOB}`, {
        leadId,
        conversationId: form.conversationId,
        notAFit: 'spam',
      }),
    );
    expect(await statusOf(leadId)).toBe('not_a_fit');
    expect(await keysSaid(leadId)).toEqual([phone]);
    expect(await suggestionsOf(leadId)).toMatchObject([{ reason: 'conversation_key' }]);

    const mine = await c.proven('Can someone come and look?');
    await c.assess(mine, []);
    expect(await statusOf(leadId)).toBe('new');
    expect(await keysSaid(leadId)).toEqual([]);
    expect(await suggestionsOf(leadId)).toEqual([]);
    const { values, unconfirmed } = await seen(leadId);
    expect(values).toMatchObject({ phone, name: 'Rude Name' });
    expect(unconfirmed).toEqual(['address', 'budget', 'name', 'phone', 'service']);
  });

  it('the number and the name are no contact detail of a booking the AI makes for V', async () => {
    const phone = '+15125551002';
    const { c, form, other } = await forged(phone);
    const mine = await c.proven('Can someone come and look?');
    const context = await turnOf(mine);
    const { leadId } = form;
    expect(context.lead).toMatchObject({ id: leadId, name: null, email: c.v, phone: null });
    expect(context.leadKeys).toEqual([{ kind: 'email', value: c.v }]);
    expect(context.input.lead.name).toBeNull();

    const prompts: string[] = [];
    const steps = [
      callTools({ name: 'offer_times', input: { preference: null, count: 1 } }),
      () => {
        const [, id] = /\\"id\\":\\"([^"\\]+)/.exec(prompts.at(-1) ?? '') ?? [];
        return callTools({ name: 'book_meeting', input: { slot_id: id ?? '' } });
      },
      say('Thanks, that is noted.'),
    ];
    c.script((prompt) => {
      prompts.push(prompt);
      const step = steps.shift();
      if (!step) throw new Error('no step left');
      return typeof step === 'function' ? step() : step;
    });
    await decideTurn(t.tenantId, context, 'auto', new AbortController().signal, 'default', {
      db: t.db,
      features: ['schedule.core', 'inbox.ai.reply'],
    });
    expect(prompts.join()).not.toContain('Rude Name');
    const [hold] = await holdsOf(t.tenantId);
    const { store } = await scheduleRecords(t.tenantId);
    const type = schedule.schedule_booking;
    const booking = await store.get(type.typeId, hold?.booking_id as string);
    expect(booking?.values[type.fields.customer_email]).toBe(c.v);
    expect(booking?.values[type.fields.customer_phone] ?? null).toBeNull();
    const event = draftOf(
      { source: 'ai', callerKind: 'inbox_lead' },
      booking as NonNullable<typeof booking>,
      schedule,
      'UTC',
    );
    expect(event.description).toContain(c.v);
    for (const forgedText of [phone, 'Rude Name']) {
      expect(JSON.stringify(booking?.values)).not.toContain(forgedText);
      expect(JSON.stringify(event)).not.toContain(forgedText);
    }
    // Nobody wrote to that number.
    const sent = await rows(
      t,
      `select 1 from tenant.inbox_messages
        where tenant_id = $1::uuid and direction = 'out' and conversation_id = $2::uuid`,
      [other.conversationId],
    );
    expect(sent).toEqual([]);
  });

  it('once V says the number, it is theirs, for a booking too', async () => {
    const phone = '+15125551003';
    const { c } = await forged(phone);
    const mine = await c.proven(`Call me at ${phone}.`);
    expect((await turnOf(mine)).lead).toMatchObject({ phone: null });
    await c.assess(mine, [['phone', phone]]);
    expect((await turnOf(mine)).lead).toMatchObject({ phone });
  });
});

describe.concurrent('a run that is cut off, and repeated', () => {
  it.each(['read', 'stored', 'saved', 'end'])(
    'after the step "%s" of the write: the same marks',
    async (step) => {
      const c = newCase();
      const form = await c.form(FORM);
      cuts.set(form.leadId, step);
      await expect(c.assess(form, FORM_FACTS)).rejects.toThrow('cut off');
      await c.assess(form, FORM_FACTS, 2);
      const all = ['address', 'budget', 'email', 'name', 'service'];
      expect((await seen(form.leadId)).unconfirmed).toEqual(all);

      // The run that hears V, cut off at the same place.
      const mine = await c.proven('I can spend about $7,000.');
      const facts: Fact[] = [['budget', '7000', 'about $7,000']];
      cuts.set(form.leadId, step);
      await expect(c.assess(mine, facts)).rejects.toThrow('cut off');
      await c.assess(mine, facts, 2);
      const { values, unconfirmed } = await seen(form.leadId);
      expect(values.budget).toEqual(usd(7000));
      expect(unconfirmed).toEqual(['address', 'name', 'service']);
    },
  );

  it('a write of the form left open when V proves to be there is finished with its marks', async () => {
    const c = newCase();
    const form = await c.form(FORM);
    cuts.set(form.leadId, 'stored');
    await expect(c.assess(form, FORM_FACTS)).rejects.toThrow('cut off');
    await c.assess(await c.proven('I can spend about $7,000.'), [
      ['budget', '7000', 'about $7,000'],
    ]);
    expect(await seen(form.leadId)).toMatchObject({
      values: { budget: usd(7000), service: 'roof repair' },
      unconfirmed: ['address', 'name', 'service'],
    });
  });

  it('a write of the form that ends after a member set the same value marks none of theirs', async () => {
    const c = newCase();
    const form = await c.form(FORM);
    cuts.set(form.leadId, 'stored');
    await expect(c.assess(form, FORM_FACTS)).rejects.toThrow('cut off');
    await edits(form.leadId, 'budget', usd(5000));
    await c.assess(form, FORM_FACTS, 2);
    const { values, unconfirmed } = await seen(form.leadId);
    expect(values.budget).toEqual(usd(5000));
    expect(unconfirmed).toEqual(['address', 'email', 'name', 'service']);
  });

  it.each([2, 3, 4])(
    'after step %i of the ingest: the name is marked, and confirmed',
    async (step) => {
      const c = newCase();
      const twice = async (mail: Mail) => {
        const { messageId, externalId } = await polled(mail);
        cuts.set(messageId, String(step));
        await expect(ingest(messageId)).rejects.toThrow('cut off');
        await ingest(messageId);
        return placeOf(messageId, externalId);
      };
      const results = [says('pass', 'forms.test')];
      const from = 'Website <no-reply@forms.test>';
      const form = await twice({
        from,
        replyTo: `Vic Form <${c.v}>`,
        results,
        text: c.text('Hi.'),
      });
      const nameOf = async () => {
        const { values, unconfirmed } = await seen(form.leadId);
        return [values.name, unconfirmed.includes('name')];
      };
      expect(await nameOf()).toEqual(['Vic Form', true]);
      const own = [says('pass', domainOf(c.v))];
      await twice({ from: `Vic Real <${c.v}>`, results: own, text: c.text('Hi.') });
      expect(await nameOf()).toEqual(['Vic Real', false]);
    },
  );
});

describe.concurrent('a merge a member decided', () => {
  /**
   * Merges `mergeId` into `keepId`, cut off once after the write of the kept lead's record. `fillable`:
   * the only fields the member may write (`leads/merge-rights.ts`).
   */
  async function merge(keepId: string, mergeId: string, fillable?: string[]) {
    const suggestionId = await inChange(t.db, async (tx) => {
      const pair = { leadId: keepId, otherLeadId: mergeId, reason: 'member' as const };
      const id = (await suggestMerge(tx, { ...pair, keyKind: null })) as string;
      const decidedBy = ws.members.admin.userId;
      await startMerge(tx, {
        suggestionId: id,
        keepId,
        mergeId,
        decidedBy,
        strangersConfirmed: true,
        ...(fillable ? { fillable } : {}),
      });
      return id;
    });
    const run = () =>
      mergeSuggested(
        contextOf(INBOX_LEADS_MERGE_JOB, `job.${INBOX_LEADS_MERGE_JOB}`, { suggestionId }),
        { schemaOf: async () => t.schema },
      );
    cuts.set(keepId, '6');
    await expect(run()).rejects.toThrow('cut off');
    await run();
    const [done] = (await suggestionsOf(keepId)).filter((s) => s.id === suggestionId);
    expect(done?.state).toBe('merged');
  }

  it('carries the name nobody confirmed to a lead without one, marked, and no other fact', async () => {
    const [c, d] = [newCase(), newCase()];
    const [form, mine] = await Promise.all([
      c.form(`${FORM} Call me at ${PHONE}.`),
      d.proven('Hello.'),
    ]);
    await c.assess(form, [...FORM_FACTS, ['phone', '+15125550142', PHONE]]);
    await merge(mine.leadId, form.leadId);
    const { values, unconfirmed } = await seen(mine.leadId);
    expect(values.name).toBe('Vic Form');
    for (const key of ['budget', 'service', 'address', 'phone'])
      expect(values[key]).toBeUndefined();
    expect(unconfirmed).toEqual(['name']);
    // The merged lead's own record can still be opened, and says the same of its facts as before.
    const { values: left, unconfirmed: still } = await seen(form.leadId);
    expect(left).toMatchObject({ budget: usd(5000), phone: '+15125550142' });
    expect(still).toEqual(['address', 'budget', 'name', 'phone', 'service']);
  });

  it('carries no name nobody confirmed, and no mark of one, where the member may not write the name', async () => {
    const [c, d] = [newCase(), newCase()];
    const [form, mine] = await Promise.all([c.form(FORM), d.proven('Hello.')]);
    await c.assess(form, FORM_FACTS);
    const before = await seen(mine.leadId);
    await merge(mine.leadId, form.leadId, []);
    const after = await seen(mine.leadId);
    expect(after.values.name).toEqual(before.values.name);
    expect(after.values.name).not.toBe('Vic Form');
    expect(after.unconfirmed).toEqual([]);
    expect((await seen(form.leadId)).values.name).toBe('Vic Form');
  });

  it('leaves a marked value of the kept lead with its mark where the member may not write the field', async () => {
    const [c, d] = [newCase(), newCase()];
    const [form, mine] = await Promise.all([c.form(FORM), d.proven('Hello.', 'Vera Real')]);
    await c.assess(form, FORM_FACTS);
    const { values: before, unconfirmed } = await seen(form.leadId);
    expect(unconfirmed).toEqual(expect.arrayContaining(['budget', 'name']));
    await edits(mine.leadId, 'budget', usd(900));
    await merge(form.leadId, mine.leadId, []);
    const after = await seen(form.leadId);
    expect(after.values).toMatchObject({ budget: before.budget, name: before.name });
    expect(after.unconfirmed).toEqual(expect.arrayContaining(['budget', 'name']));
  });

  it('keeps the marks of the kept lead, and gives way to what the other lead has confirmed', async () => {
    const [c, d] = [newCase(), newCase()];
    const [form, mine] = await Promise.all([
      c.form(`${FORM} Call me at ${PHONE}.`),
      d.proven('Hello.', 'Vera Real'),
    ]);
    await c.assess(form, [...FORM_FACTS, ['phone', '+15125550142', PHONE]]);
    await edits(mine.leadId, 'budget', usd(900));
    await merge(form.leadId, mine.leadId);
    expect(await seen(form.leadId)).toMatchObject({
      values: {
        name: 'Vera Real',
        budget: usd(900),
        service: 'roof repair',
        phone: '+15125550142',
      },
      unconfirmed: ['address', 'phone', 'service'],
    });
    // The assessment a merge asks for hears V only, and leaves the rest as it is.
    d.script(() => found([]));
    await aMinuteLater(form.leadId);
    await assessAsked(
      contextOf(INBOX_LEADS_ASSESS_JOB, `job.${INBOX_LEADS_ASSESS_JOB}`, { leadId: form.leadId }),
    );
    expect(await seen(form.leadId)).toMatchObject({
      values: { budget: usd(900), phone: '+15125550142' },
      unconfirmed: ['address', 'phone', 'service'],
    });
  });

  it('between two leads nobody proved: a marked value takes no other’s place', async () => {
    const [c, d] = [newCase(), newCase()];
    const [one, two] = await Promise.all([
      c.form(`Call me at ${PHONE}.`),
      d.form('Call me at +1 512 555 0143.'),
    ]);
    await Promise.all([
      c.assess(one, [['phone', '+15125550142', PHONE]]),
      d.assess(two, [['phone', '+15125550143', '+1 512 555 0143']]),
    ]);
    await merge(one.leadId, two.leadId);
    expect(await seen(one.leadId)).toMatchObject({
      values: { phone: '+15125550142' },
      unconfirmed: expect.arrayContaining(['name', 'phone']),
    });
  });

  it('into a lead nobody proved and without a name: only the name is carried', async () => {
    const [c, d] = [newCase(), newCase()];
    const [one, nameless] = await Promise.all([
      c.form(`Call me at ${PHONE}.`),
      d.form('Hello.', ''),
    ]);
    await c.assess(one, [['phone', '+15125550142', PHONE]]);
    await merge(nameless.leadId, one.leadId);
    const { values, unconfirmed } = await seen(nameless.leadId);
    expect(values.phone).toBeUndefined();
    expect(values.name).toBe('Vic Form');
    expect(unconfirmed).toContain('name');
  });
});

describe.concurrent('the proof beside each message', () => {
  interface Item {
    row: { id: string };
    senderProven: boolean | null;
  }
  /** What both procedures say of each of the messages, which are on one lead. */
  async function toldOf(written: readonly Written[]) {
    const { leadId } = written[0] as Written;
    const conversations = [...new Set(written.map((m) => m.conversationId))];
    const [timeline, ...lists] = await Promise.all([
      call<{ items: Item[] }>('inbox.leads.timeline', { leadId }),
      ...conversations.map((conversationId) =>
        call<{ items: Item[] }>('inbox.messages.list', { conversationId }),
      ),
    ]);
    return written.map(({ messageId, conversationId }) => {
      const of = (page?: { items: Item[] }) =>
        page?.items.find((item) => item.row.id === messageId)?.senderProven;
      expect(of(lists[conversations.indexOf(conversationId)])).toBe(of(timeline));
      return of(timeline);
    });
  }
  const told = async (written: Written) => (await toldOf([written]))[0];
  const v = () => `${unique('vera')}@${unique('home-')}.test`;

  it('is true for a proven email, and false for every other one in a mailbox whose server is believed', async () => {
    const a = v();
    const pass = says('pass', domainOf(a));
    const mine = await receive({ from: a, text: 'Hello.', results: [pass] });
    expect(await told(mine)).toBe(true);
    const evil = 'mallory@evil.test';
    const unproven: Mail[] = [
      { from: a, text: 'No header.' },
      { from: a, text: 'None.', results: [says('none', domainOf(a))] },
      { from: a, text: 'Failed.', results: [says('fail', domainOf(a))] },
      { from: evil, replyTo: a, text: 'Reply-To.', results: [says('pass', 'evil.test')] },
      {
        from: evil,
        text: 'In the thread.',
        results: [says('pass', 'evil.test')],
        inReplyTo: mine.externalId,
      },
    ];
    const stored = await Promise.all(unproven.map(receive));
    for (const { leadId } of stored) expect(leadId).toBe(mine.leadId);
    const answers = await toldOf(stored);
    expect(answers.map((answer, i) => [unproven[i]?.text, answer])).toEqual(
      unproven.map(({ text }) => [text, false]),
    );
  });

  it('is null where nothing can be known: a mailbox whose server is not believed, another channel, our own message, one from before', async () => {
    const other = v();
    const ofOther = domainOf(other);
    const answers = await toldOf(
      await Promise.all(
        [[says('pass', ofOther)], [says('fail', ofOther)], []].map((results) =>
          receive({ from: other, text: 'Hello.', results, host: IMAP_HOST }),
        ),
      ),
    );
    expect(answers).toEqual([null, null, null]);
    expect(await told(await onChat({ from: unique('p'), text: 'Hello.' }))).toBeNull();

    const a = v();
    const mine = await receive({ from: a, text: 'Hello.', results: [says('pass', domainOf(a))] });
    const ours = await call<Item & { senderProven: unknown }>('inbox.messages.send', {
      leadId: mine.leadId,
      conversationId: mine.conversationId,
      text: 'Our answer.',
      commandId: newId(),
    });
    expect(ours.senderProven).toBeNull();
    expect(await told({ ...mine, messageId: ours.row.id })).toBeNull();
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_messages set sender_proven = null, seq = null
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, mine.messageId],
      ),
    );
    expect(await told(mine)).toBeNull();
  });

  it('is null while the email is being stored: a stranger in the thread of V would read true', async () => {
    const a = v();
    const mine = await receive({ from: a, text: 'Hello.', results: [says('pass', domainOf(a))] });
    const { messageId } = await polled({
      from: 'mallory@evil.test',
      text: 'And me.',
      results: [says('pass', 'evil.test')],
      inReplyTo: mine.externalId,
    });
    cuts.set(messageId, '4');
    await expect(ingest(messageId)).rejects.toThrow('cut off');
    const [row] = await rows<{ sender_proven: boolean; state: string }>(
      t,
      `select sender_proven, state from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [messageId],
    );
    expect(row).toEqual({ sender_proven: true, state: 'staged' });
    expect(await told({ ...mine, messageId })).toBeNull();
    await ingest(messageId);
    expect(await told({ ...mine, messageId })).toBe(false);
  });

  it('every reader of the column takes null as it takes false', async () => {
    /** What each reader answers of an unproven email of a lead that shares its address with another. */
    const readers = async (host: string) => {
      const a = v();
      const m = await receive({ from: a, text: 'Hello.', results: [says('none', 'x.test')], host });
      const from = unique('p');
      await onChat({ from, text: 'Hello.' });
      const other = await onChat({ from, email: a, text: 'My address.' });
      const [pair] = await suggestionsOf(m.leadId);
      // As if it had been judged with a key verified on both sides.
      const judgedAgain = await inChange(t.db, async (tx) => {
        await tx.query(
          `update tenant.inbox_merge_suggestions set reason = 'shared_channel_key'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, pair?.id],
        );
        return (await toUnverified(tx, pair?.id as string)).length;
      });
      const context = await readContext(t.db, await ownRecords(), {
        conversationId: m.conversationId,
        channelKind: 'email',
        unanswered: 1,
        settings: parseAiSettings({}),
      });
      const stop = await receive({ from: a, text: 'STOP', results: [], host });
      const start = await receive({ from: a, text: 'START', results: [], host });
      const [thread] = await rows<{ out: boolean }>(
        t,
        `select i.opted_out_at is not null as out from tenant.inbox_identities i
           join tenant.inbox_threads th on th.tenant_id = i.tenant_id and th.identity_id = i.id
          where i.tenant_id = $1::uuid and th.conversation_id = $2::uuid`,
        [start.conversationId],
      );
      return {
        stored: await rows(
          t,
          `select sender_proven from tenant.inbox_messages
            where tenant_id = $1::uuid and message_id = any($2::uuid[])`,
          [[m.messageId, stop.messageId, start.messageId]],
        ),
        answers: {
          apart: other.leadId !== m.leadId,
          reason: pair?.reason,
          judgedAgain,
          proof: await leadProof(t.db, m.leadId),
          unheard: (await unheardMail(t.db, [m.messageId], true)).size,
          theirs: await leadIsTheirs(t.db, m.conversationId, m.leadId),
          tools: context?.lead,
          optedOut: thread?.out,
        },
      };
    };
    const [unproven, unknown] = await Promise.all([readers(GOOGLE), readers(IMAP_HOST)]);
    expect(unproven.stored).toEqual(Array(3).fill({ sender_proven: false }));
    expect(unknown.stored).toEqual(Array(3).fill({ sender_proven: null }));
    expect(unknown.answers).toEqual(unproven.answers);
    expect(unknown.answers).toEqual({
      apart: true,
      reason: 'unverified_channel_key',
      judgedAgain: 1,
      proof: { verified: false, unprovenMail: true },
      unheard: 1,
      theirs: false,
      tools: null,
      optedOut: true,
    });
  });
});
