// What a forged email may do to a lead (TINB4S08c; docs/ARCHITECTURE.md, "What an email's sender proves").
// Anybody can write any address into From or Reply-To, so an email lands on the lead of a person who
// may not have sent it. Every email here is raw MIME with the headers a receiving server writes, taken
// in by the poll of its mailbox and stored by the real ingest; the model is a mock. Each case of
// `FORGERIES` is red on the code before this step; the genuine mails and the leads of unproven writers
// passed there too and must go on passing, as each says.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../../src/auth/index.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { setMailTransportForTests } from '../../../src/inbox/email/mailbox.ts';
import { INBOX_EMAIL_POLL_JOB, pollEmail } from '../../../src/inbox/email/poll.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import {
  bindLeads,
  type LeadAssessmentKey,
  type LeadBinding,
  type LeadMap,
} from '../../../src/inbox/leads/binding.ts';
import { ASSESS_EVERY_SECONDS, assessAsked } from '../../../src/inbox/leads/job.ts';
import { mergeSuggested } from '../../../src/inbox/leads/jobs.ts';
import {
  INBOX_LEADS_ASSESS_JOB,
  INBOX_LEADS_MERGE_JOB,
  type MergeReason,
  suggestMerge,
} from '../../../src/inbox/leads/match.ts';
import { betweenStrangers, startMerge } from '../../../src/inbox/leads/merge.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { renderWithAccess } from '../../../src/notifications/render.ts';
import { callTools, say } from '../ai/conversations.ts';
import { sameHoursOn, TEST_BUSINESS } from '../ai/fixtures.ts';
import { IMAP_HOST, INBOX, MAIL_PASSWORD, rawEmail, SMTP_HOST } from '../email/fixtures.ts';
import { createFakeMailTransport, type FakeMailTransport } from '../email/mail-server.ts';
import {
  addChannel,
  addVerifiedEmailChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  releaseFixtureRoutes,
  rows,
  testMessage,
  unique,
} from '../support.ts';

const GOOGLE = 'imap.gmail.com';
/** The CRM template's role `admin`: reads and updates every conversation. */
const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';
const system = { userId: null, staffId: null, requestId: 'forged-sender-test' };
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;

interface Tenant extends InboxTenant {
  lead: LeadBinding;
  test: StageChannel;
  widget: StageChannel;
  /** The mailboxes by their server, and the channel of each. */
  boxes: Record<string, { fake: FakeMailTransport; channelId: string }>;
}
/** The tenant of the leads, and the one whose AI is used up. */
let t: Tenant;
let u: Tenant;
const mailboxes = new Map<string, FakeMailTransport>();

async function tenant(prefix: string): Promise<Tenant> {
  const made = await inboxTenant(prefix);
  await grantFeatures(made.tenantId, [
    'inbox.email',
    'inbox.ai.leads',
    'inbox.ai.reply',
    'notifications.inbox',
    'notifications.email',
  ]);
  const lead = await bindLeads(made.db, system, made.schema, leadMap);
  const boxes: Tenant['boxes'] = {};
  for (const host of [GOOGLE, IMAP_HOST]) {
    const address = `${unique('office-')}@${INBOX.split('@')[1]}`;
    const fake = createFakeMailTransport();
    mailboxes.set(address, fake);
    const channelId = await addVerifiedEmailChannel(made, {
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
  const [test, widget] = [await addChannel(made, 'test'), await addChannel(made, 'widget')];
  await inChange(made.db, async (tx) => {
    const always = sameHoursOn(
      ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
      '00:00',
      '23:59',
    );
    const ai = {
      enabled: true,
      business: { ...TEST_BUSINESS, timeZone: 'UTC' },
      hours: { weekly: always, usFederalHolidays: false, afterHoursMode: 'normal' },
    };
    await tx.query('update tenant.inbox_settings set ai = $2::jsonb where tenant_id = $1::uuid', [
      tx.tenantId,
      JSON.stringify(ai),
    ]);
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
  const all = { ...made, lead, test, widget, boxes };
  await poll(all); // places the cursors
  return all;
}

beforeAll(async () => {
  const boxOf = (username: string) => {
    const fake = mailboxes.get(username);
    if (!fake) throw new Error('no such mailbox');
    return fake;
  };
  setMailTransportForTests({
    openMailbox: (server, login) => boxOf(login.username).openMailbox(server, login),
    openSmtp: (server, login) => boxOf(login.username).openSmtp(server, login),
    checkSmtp: (server, login) => boxOf(login.username).checkSmtp(server, login),
  });
  inboxModelHooks.writeUsage = async () => {};
  limitTo(undefined);
  replyHooks.now = () => new Date(Date.now() + 6_000); // past the debounce
  [t, u] = await Promise.all([tenant('inforge'), tenant('inforge2')]);
  const anybody = Array.from({ length: 60 }, () => ({ from: person('any'), text: 'Hello?' }));
  [, flood] = await Promise.all([takeInCases(), receive(u, anybody)]);
}, 60_000);

const defaultRuntime = inboxModelHooks.runtime;
afterEach(() => {
  modelHooks.languageModel = null;
  limitTo(undefined);
});
afterAll(async () => {
  setMailTransportForTests(null);
  inboxModelHooks.runtime = defaultRuntime;
  replyHooks.now = () => new Date();
  await releaseFixtureRoutes();
  await withConn('dispatch', 'tenant', async (c) => {
    const ids = [t.tenantId, u.tenantId];
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 30_000);

/** The tenants' daily AI requests; undefined: the default. */
function limitTo(aiRequests: number | undefined) {
  const limits = aiRequests === undefined ? {} : { aiRequests };
  inboxModelHooks.runtime = { get: async () => ({ limits }) as unknown as TenantState };
}

// ---------- mail ----------

/** The context of a run, as the runner builds it; without `topic` a scheduled one. */
function contextOf(w: Tenant, job: string, topic?: string, payload: Json = {}): JobContext {
  const id = newId();
  return {
    job,
    tenantId: w.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: w.db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    ...(topic ? { event: { id, topic, payload, createdAt: new Date() } } : {}),
    idempotencyKey: `${job}:${id}`,
    commit: (change) => commitChange(w.db, change),
  };
}

const poll = async (w: Tenant) => {
  while (await pollEmail(contextOf(w, INBOX_EMAIL_POLL_JOB))) {
    // More is waiting.
  }
};

interface Written {
  messageId: string;
  /** Its Message-ID, for a reply to it. */
  externalId: string;
  conversationId: string;
  leadId: string;
}
/** A message as it is stored: its conversation, and the lead of that conversation. */
async function storedAt(w: Tenant, channelId: string, externalId: string): Promise<Written> {
  const [row] = await rows<{ message_id: string; conversation_id: string; lead_id: string }>(
    w,
    `select m.message_id, m.conversation_id, i.lead_id from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.channel_id = $2::uuid and m.external_id = $3
        and m.direction = 'in' and m.state = 'stored'`,
    [channelId, externalId],
  );
  if (!row) throw new Error('the message is not stored');
  return {
    messageId: row.message_id,
    externalId,
    conversationId: row.conversation_id,
    leadId: row.lead_id,
  };
}

/** What the server of a Google mailbox writes on a message from `domain`. */
const says = (dmarc: string, domain: string) =>
  `mx.google.com; spf=pass (google.com: domain of x@${domain} designates 192.0.2.1 as permitted sender) smtp.mailfrom=x@${domain}; dmarc=${dmarc} (p=NONE sp=NONE dis=NONE) header.from=${domain}`;

interface Mail {
  from: string;
  text: string;
  replyTo?: string;
  inReplyTo?: string;
  /** The `Authentication-Results` headers, the topmost first. */
  results?: readonly string[];
  /** The server of the mailbox it arrives in. */
  host?: string;
}
/** Puts the mails into their mailboxes, polls, and stores each with the ingest; one call at a time. */
function receive(w: Tenant, mails: readonly Mail[]): Promise<Written[]> {
  const taken = (receiving.get(w.tenantId) ?? Promise.resolve()).then(() => takeIn(w, mails));
  receiving.set(
    w.tenantId,
    taken.catch(() => {}),
  );
  return taken;
}
const receiving = new Map<string, Promise<unknown>>();
async function takeIn(w: Tenant, mails: readonly Mail[]): Promise<Written[]> {
  const sent = mails.map(({ results = [], host = GOOGLE, ...mail }) => {
    const box = w.boxes[host];
    if (!box) throw new Error('no such mailbox');
    const messageId = `<${unique('m')}${newId()}@mail.test>`;
    const top = results.map((r) => `Authentication-Results: ${r}\r\n`).join('');
    const { messages } = box.fake.folder;
    const uid = (messages.at(-1)?.uid ?? 0) + 1;
    const date = new Date().toUTCString();
    messages.push({ uid, raw: top + rawEmail({ ...mail, messageId, date }) });
    return { messageId, channelId: box.channelId };
  });
  await poll(w);
  const waiting = await rows<{ message_id: string }>(
    w,
    `select message_id from tenant.inbox_messages
      where tenant_id = $1::uuid and state = 'staged' and direction = 'in' order by created_at`,
  );
  const next = async () => {
    for (let row = waiting.shift(); row; row = waiting.shift())
      await ingestStaged(jobContext(w, row.message_id), { schemaOf: async () => w.schema });
  };
  await Promise.all(Array.from({ length: 8 }, next));
  return Promise.all(sent.map((m) => storedAt(w, m.channelId, m.messageId)));
}
const mail = async (input: Mail, w = t) => (await receive(w, [input]))[0] as Written;
const domainOf = (address: string) => address.split('@')[1] as string;
/** A genuine mail of `from`, whose server says so. */
const genuine = (from: string, text: string, w = t, more: Partial<Mail> = {}) =>
  mail({ from, text, results: [says('pass', domainOf(from))], ...more }, w);

/** A message of the test channel, whose sender fields the channel verifies; or of the widget. */
async function direct(input: MessageInput, channel = t.test, w = t): Promise<Written> {
  const message = { ...testMessage(input), channel: channel.kind } as NormalizedInbound;
  const { messageId } = await stageInbound(w.db, channel, message);
  await ingestStaged(jobContext(w, messageId), { schemaOf: async () => w.schema });
  return storedAt(w, channel.id, message.externalMessageId);
}

const person = (name: string) => `${unique(name)}@${unique('home-')}.test`;

/** The ways to write to us in the name of `v`; `thread`: the Message-ID of a mail of theirs. */
const FORGERIES: Record<string, (v: string, thread: string) => Omit<Mail, 'text'>> = {
  'a foreign Reply-To under a proven From': (v) => ({
    from: 'mallory@evil.test',
    replyTo: v,
    results: [says('pass', 'evil.test')],
  }),
  'a From the server calls forged': (v) => ({ from: v, results: [says('fail', domainOf(v))] }),
  'a passed DMARC in the mailbox of another provider': (v) => ({
    from: v,
    results: [says('pass', domainOf(v))],
    host: IMAP_HOST,
  }),
  'a proven stranger in the thread of the person': (_v, thread) => ({
    from: 'mallory@evil.test',
    results: [says('pass', 'evil.test')],
    inReplyTo: thread,
  }),
  'no result of the server at all': (v) => ({ from: v }),
  'a domain without DMARC': (v) => ({ from: v, results: [says('none', domainOf(v))] }),
  "a passed DMARC of the sender's own below the header of the server": (v) => ({
    from: v,
    results: [says('none', domainOf(v)), says('pass', domainOf(v))],
  }),
};

// ---------- the cases, taken in together: each poll and each mail costs time ----------

type Half = 'merge' | 'assess';
interface Case {
  v: string;
  /** What V, or somebody nobody proved, wrote first; its thread is V's. */
  first: Written;
  forged: Written;
  /** Of `assess`: what V wrote after the forged mail, and V's lead before it was assessed. */
  next?: Written;
  before?: Awaited<ReturnType<typeof leadOf>>;
}
const cases = new Map<string, Case>();
const caseOf = (half: Half, name: string): Case => {
  const found = cases.get(`${half}:${name}`);
  if (!found) throw new Error('no such case');
  return found;
};

/** 60 mails from 60 addresses, for the notices. */
let flood: Written[];

/**
 * Of each forgery one V for the merges, whom nobody proved before, so only the forged mail could prove
 * them, and one for the assessments, who is proven and was assessed before it came.
 */
async function takeInCases(): Promise<void> {
  const all = (['merge', 'assess'] as const).flatMap((half) =>
    Object.entries(FORGERIES).map(([name, forge]) => ({ half, name, forge, v: person('vera') })),
  );
  const firsts = await receive(
    t,
    all.map(({ half, v }) =>
      half === 'merge'
        ? { from: v, text: 'First.' }
        : { from: v, text: `V-WORDS ${QUALIFYING}`, results: [says('pass', domainOf(v))] },
    ),
  );
  scripted(QUALIFYING_FACTS);
  const taken = await Promise.all(
    all.map(async (one, i) => {
      const first = firsts[i] as Written;
      if (one.half === 'merge') return { ...one, first };
      await assessStored(first);
      await aMinuteLater(first.leadId);
      return { ...one, first, before: await leadOf(first.leadId) };
    }),
  );
  const forged = await receive(
    t,
    taken.map(({ forge, v, first }) => ({ ...forge(v, first.externalId), text: FORGED })),
  );
  const assessed = taken.filter((one) => one.half === 'assess');
  const next = await receive(
    t,
    assessed.map(({ v }) => ({
      from: v,
      text: 'V-NEXT and one more thing.',
      results: [says('pass', domainOf(v))],
    })),
  );
  for (const [i, { half, name, forge: _, ...one }] of taken.entries()) {
    const at = assessed.findIndex((a) => a.half === half && a.name === name);
    cases.set(`${half}:${name}`, {
      ...one,
      forged: forged[i] as Written,
      ...(at < 0 ? {} : { next: next[at] as Written }),
    });
  }
}

// ---------- merges ----------

interface Suggestion extends Record<string, unknown> {
  id: string;
  reason: string;
  state: string;
}
const suggestionsOf = (x: string, y: string) =>
  rows<Suggestion>(
    t,
    `select id, reason, state from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and lead_id = least($2::uuid, $3::uuid)
        and other_lead_id = greatest($2::uuid, $3::uuid) order by reason`,
    [x, y],
  );
/** Runs the merge job of every suggestion of the pair, as the ingest, the sweeper or a merge queue it. */
async function mergeJobs(x: string, y: string) {
  for (const { id } of await suggestionsOf(x, y)) {
    for (let run = 0; run < 2; run++) {
      const topic = `job.${INBOX_LEADS_MERGE_JOB}`;
      await mergeSuggested(contextOf(t, INBOX_LEADS_MERGE_JOB, topic, { suggestionId: id }), {
        schemaOf: async () => t.schema,
      });
    }
  }
  return (await suggestionsOf(x, y)).map(({ reason, state }) => [reason, state]);
}
const strangers = async (x: string, y: string) => {
  const ids = (await suggestionsOf(x, y)).map((s) => s.id);
  return (await t.db.read((tx) => betweenStrangers(tx, ids))).size === ids.length;
};
/** A lead of the test channel that then proves the address `email`. */
async function proving(email: string): Promise<Written> {
  const from = unique('p');
  await direct({ from, text: 'Hello.' });
  return direct({ from, email, text: 'This is my address.' });
}
const LEFT_TO_A_MEMBER = [['unverified_channel_key', 'open']];

describe.concurrent('two leads with one email address', () => {
  it.each(Object.keys(FORGERIES))(
    '%s: never merged without a member, who is told that they may be strangers',
    async (name) => {
      const { v, first, forged } = caseOf('merge', name);
      expect(forged.leadId).toBe(first.leadId);
      const other = await proving(v);
      expect(other.leadId).not.toBe(forged.leadId);
      expect(await mergeJobs(forged.leadId, other.leadId)).toEqual(LEFT_TO_A_MEMBER);
      expect(await strangers(forged.leadId, other.leadId)).toBe(true);
    },
  );

  it('a genuine mail: merged, also when a forged one came first and the pair waited (the merge alone passed before)', async () => {
    const v = person('vera');
    const first = await genuine(v, 'Hello.');
    const other = await proving(v);
    expect(await mergeJobs(first.leadId, other.leadId)).toEqual([['shared_channel_key', 'merged']]);

    const w = person('wanda');
    const forged = await mail({ from: w, text: 'Hello.' });
    const later = await proving(w);
    expect(await mergeJobs(forged.leadId, later.leadId)).toEqual(LEFT_TO_A_MEMBER);
    await genuine(w, 'Now it is me.');
    const [shared] = (await suggestionsOf(forged.leadId, later.leadId)).filter(
      (s) => s.reason === 'shared_channel_key',
    );
    expect(shared).toMatchObject({ state: 'open' });
    expect(await strangers(forged.leadId, later.leadId)).toBe(false);
    expect(await mergeJobs(forged.leadId, later.leadId)).toContainEqual([
      'shared_channel_key',
      'merged',
    ]);
  });

  it('an address of a channel removed before its kind was kept is proved by nothing', async () => {
    const v = person('vera');
    const old = await mail({ from: v, text: 'Hello.' });
    // As a row from before migration 3616 whose channel is gone: neither says what it was.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_identities set channel_kind = null, channel_id = $3::uuid
          where tenant_id = $1::uuid and external_id = $2`,
        [tx.tenantId, v, newId()],
      ),
    );
    const other = await proving(v);
    expect(await mergeJobs(old.leadId, other.leadId)).toEqual(LEFT_TO_A_MEMBER);
  });

  it('a proven stranger in the thread of V has not proved an address of their own there', async () => {
    const [v, x] = [person('vera'), person('xaver')];
    const mine = await genuine(v, 'Hello.');
    const theirs = await genuine(x, 'And hello.', t, { inReplyTo: mine.externalId });
    expect(theirs.conversationId).toBe(mine.conversationId);
    const [{ lead_id: leadOfX } = { lead_id: '' }] = await rows<{ lead_id: string }>(
      t,
      'select lead_id from tenant.inbox_identities where tenant_id = $1::uuid and external_id = $2',
      [x],
    );
    const other = await proving(x);
    expect(await mergeJobs(leadOfX, other.leadId)).toEqual(LEFT_TO_A_MEMBER);
  });

  it.each([false, true])(
    'a suggestion open from before is judged again: it is not merged, says so, and a later proof merges it (beside one that waits for a member: %s)',
    async (beside) => {
      const v = person('vera');
      const forged = await mail({ from: v, text: 'Hello.' });
      const other = await proving(v);
      // As the code before this step wrote it.
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_merge_suggestions set reason = 'shared_channel_key'
          where tenant_id = $1::uuid and lead_id = least($2::uuid, $3::uuid)
            and other_lead_id = greatest($2::uuid, $3::uuid)`,
          [tx.tenantId, forged.leadId, other.leadId],
        ),
      );
      const [open] = await suggestionsOf(forged.leadId, other.leadId);
      if (beside) {
        const reason: MergeReason = 'unverified_channel_key';
        const pair = { leadId: forged.leadId, otherLeadId: other.leadId, reason };
        await inChange(t.db, (tx) => suggestMerge(tx, { ...pair, keyKind: 'email' }));
      }
      expect(await strangers(forged.leadId, other.leadId)).toBe(true);
      const start = inChange(t.db, (tx) =>
        startMerge(tx, {
          suggestionId: open?.id as string,
          keepId: forged.leadId,
          mergeId: other.leadId,
          decidedBy: null,
        }),
      );
      await expect(start).rejects.toMatchObject({ issues: [{ code: 'inbox_leads_member' }] });
      expect(await mergeJobs(forged.leadId, other.leadId)).toEqual(LEFT_TO_A_MEMBER);
      await genuine(v, 'It is me.');
      expect(await mergeJobs(forged.leadId, other.leadId)).toContainEqual([
        'shared_channel_key',
        'merged',
      ]);
    },
  );
});

// ---------- assessments ----------

type Answer = ReturnType<typeof say>;
/** A model that gives `answer`; `during` runs in each call. */
function scripted(answer: Answer, during?: () => Promise<unknown>) {
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      await during?.();
      return answer;
    },
  });
  modelHooks.languageModel = model;
  return {
    calls: () => model.doGenerateCalls.length,
    sent: () => JSON.stringify(model.doGenerateCalls.at(-1)?.prompt),
  };
}
const found = (...facts: [key: string, value: string, quote?: string][]) =>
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
const assess = (payload: Json, topic = `job.${INBOX_LEADS_ASSESS_JOB}`) =>
  assessAsked(contextOf(t, INBOX_LEADS_ASSESS_JOB, topic, payload));
const assessStored = (m: Written) =>
  assess(
    { conversationId: m.conversationId, messageId: m.messageId, direction: 'in' },
    INBOX_MESSAGE_STORED,
  );
/** As if the last run of the lead began a minute earlier. */
const aMinuteLater = (leadId: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_lead_assessments
          set last_run_at = last_run_at - make_interval(secs => $3)
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, leadId, ASSESS_EVERY_SECONDS],
    ),
  );
async function recordOf(leadId: string) {
  const { store } = await inboxRecords(t.tenantId);
  const row = await store.get(t.lead.typeId, leadId);
  if (!row) throw new Error('the lead record is gone');
  return row;
}
/** The mapped values of a lead by their keys. */
async function leadOf(leadId: string) {
  const { values } = await recordOf(leadId);
  const keys = Object.keys(t.lead.fields) as LeadAssessmentKey[];
  const mapped = keys.map((key) => [key, values[t.lead.fields[key] as string] ?? null]);
  return {
    ...(Object.fromEntries(mapped) as Partial<Record<LeadAssessmentKey, unknown>>),
    status: values[t.lead.statusFieldId],
  };
}
const assessmentOf = async (leadId: string) =>
  (
    await rows<Record<string, unknown>>(
      t,
      `select * from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [leadId],
    )
  )[0];
/** The keys of the lead that were found in what somebody wrote. */
const saidOf = async (leadId: string) =>
  (
    await rows<{ value: string }>(
      t,
      `select value from tenant.inbox_identity_keys
        where tenant_id = $1::uuid and lead_id = $2::uuid and source = 'conversation'`,
      [leadId],
    )
  ).map((k) => k.value);
const mark = (m: Written) =>
  assess({ leadId: m.leadId, conversationId: m.conversationId, notAFit: 'spam' });

/** A message with every fact the settings require, and what the model reads in it. */
const QUALIFYING = 'I need roof repair at 12 Main St, Austin 78701, as soon as possible.';
const QUALIFIES: [string, string, string?][] = [
  ['address', '12 Main St, Austin 78701'],
  ['service', 'roof repair'],
  ['urgency', 'high', 'as soon as possible'],
];
const QUALIFYING_FACTS = found(...QUALIFIES);
const FORGED = 'FORGED-WORDS: paint my shed at 9 Evil Rd, Austin 78702, call +1 512 555 0199.';
const FORGED_FACTS = found(
  ['address', '9 Evil Rd, Austin 78702'],
  ['service', 'paint my shed'],
  ['phone', '+15125550199', '+1 512 555 0199'],
);
/** What a model reads that was sent the words of both: without the forged ones no number is kept. */
const BOTH_FACTS = found(...QUALIFIES, ['phone', '+15125550199', '+1 512 555 0199']);

describe('the assessment of the lead of V, who is proven', () => {
  it.each(Object.keys(FORGERIES))(
    '%s: starts nothing, is not sent to the model and changes nothing of the record',
    async (name) => {
      const { v, first, forged, next, before } = caseOf('assess', name);
      const { leadId } = first;
      expect(before).toMatchObject({ status: 'qualified', email: v, phone: null });
      expect(forged.leadId).toBe(leadId); // the members see it there, as before
      const { last_run_at: at } = (await assessmentOf(leadId)) ?? {};
      const model = scripted(BOTH_FACTS);
      expect(await assessStored(forged)).toBeUndefined();
      expect(model.calls()).toBe(0);
      expect(await leadOf(leadId)).toEqual(before);

      // What the reply engine made of it says nothing of V. In V's own thread it asks for V's facts.
      const inVsThread = forged.conversationId === first.conversationId;
      await mark(forged);
      expect(model.calls()).toBe(inVsThread ? 1 : 0);
      if (inVsThread) await aMinuteLater(leadId);
      else expect((await assessmentOf(leadId))?.last_run_at).toEqual(at);

      expect(await assessStored(next as Written)).toBeUndefined();
      expect(model.sent()).toContain('V-WORDS');
      expect(model.sent()).toContain('V-NEXT');
      expect(model.sent()).not.toContain('FORGED-WORDS');
      expect(await leadOf(leadId)).toEqual({ ...before, assessedAt: expect.any(String) });
      expect(await assessmentOf(leadId)).toMatchObject({ not_a_fit_code: null });
      expect(await saidOf(leadId)).toEqual([]);
    },
  );

  it('is the same when V is proven on another channel only, however many forged conversations there are', async () => {
    const v = person('vera');
    const from = unique('v');
    const first = await direct({ from, email: v, text: `V-WORDS ${QUALIFYING}` });
    const forged = await receive(
      t,
      Array.from({ length: 4 }, () => ({ from: v, text: FORGED })),
    );
    expect(new Set(forged.map((m) => m.leadId))).toEqual(new Set([first.leadId]));
    const model = scripted(QUALIFYING_FACTS);
    for (const m of forged) await assessStored(m);
    expect(model.calls()).toBe(0);
    // Without a conversation named: V's, though the forged ones are newer.
    await assess({ leadId: first.leadId });
    expect(model.calls()).toBe(1);
    expect(model.sent()).toContain('V-WORDS');
    expect(model.sent()).not.toContain('FORGED-WORDS');
  });

  it('a forged mail does not name V, whose name nobody knows yet; a genuine one does', async () => {
    const v = person('vera');
    const { leadId } = await genuine(v, 'Hello.');
    const name = (await leadOf(leadId)).name;
    const forged = await mail({ from: `Rude Name <${v}>`, text: 'Hello.' });
    expect(forged.leadId).toBe(leadId);
    expect((await leadOf(leadId)).name).toBe(name);
    await genuine(`Vera Real <${v}>`, 'It is me.', t, { results: [says('pass', domainOf(v))] });
    expect((await leadOf(leadId)).name).toBe('Vera Real');
  });

  it('takes a genuine mail as before (passed before): V is assessed from it, and the mark of the AI counts', async () => {
    const m = await genuine(person('vera'), FORGED);
    scripted(FORGED_FACTS);
    await assessStored(m);
    expect(await leadOf(m.leadId)).toMatchObject({ service: 'paint my shed' });
    expect(await saidOf(m.leadId)).toEqual(['+15125550199']);
    await aMinuteLater(m.leadId);
    await mark(m);
    expect(await leadOf(m.leadId)).toMatchObject({ status: 'not_a_fit' });
  });
});

describe('a lead with unproven emails only', () => {
  it("is their writer's own and is assessed from them (passed before): a mailbox where nobody is proven", async () => {
    const v = person('vera');
    const results = [says('pass', domainOf(v))];
    const m = await mail({ from: v, results, host: IMAP_HOST, text: `V-WORDS ${QUALIFYING}` });
    const model = scripted(QUALIFYING_FACTS);
    await assessStored(m);
    expect(model.sent()).toContain('V-WORDS');
    expect(await leadOf(m.leadId)).toMatchObject({ status: 'qualified', service: 'roof repair' });
    await aMinuteLater(m.leadId);
    await mark(m);
    expect(await leadOf(m.leadId)).toMatchObject({ status: 'not_a_fit' });
  });

  it('so is a contact form (no-reply From, the visitor in Reply-To) (passed before)', async () => {
    const v = person('visitor');
    const from = 'Website <no-reply@forms.test>';
    const results = [says('pass', 'forms.test')];
    const m = await mail({ from, replyTo: `Vic <${v}>`, results, text: QUALIFYING });
    scripted(QUALIFYING_FACTS);
    await assessStored(m);
    expect(await leadOf(m.leadId)).toMatchObject({ email: v, status: 'qualified', name: 'Vic' });
  });

  it('a mail the server calls forged is no word of theirs: it starts nothing and is not sent to the model', async () => {
    const v = person('vera');
    const mine = await mail({ from: v, text: `V-WORDS ${QUALIFYING}` });
    const { leadId } = mine;
    scripted(QUALIFYING_FACTS);
    await assessStored(mine);
    const before = await leadOf(leadId);
    expect(before).toMatchObject({ status: 'qualified', service: 'roof repair', phone: null });
    await aMinuteLater(leadId);

    const forged = await mail({ from: v, text: FORGED, results: [says('fail', domainOf(v))] });
    expect(forged.leadId).toBe(leadId); // the members see it there
    const model = scripted(BOTH_FACTS);
    await assessStored(forged);
    expect(model.calls()).toBe(0);
    // The next run of the lead does not hear it either.
    await assessStored(await mail({ from: v, text: 'V-NEXT and one more thing.' }));
    expect(model.sent()).toContain('V-WORDS');
    expect(model.sent()).toContain('V-NEXT');
    expect(model.sent()).not.toContain('FORGED-WORDS');
    expect(await leadOf(leadId)).toEqual({ ...before, assessedAt: expect.any(String) });
    expect(await saidOf(leadId)).toEqual([]);
  });

  it('gives back what they gave once V proves to be there: the mark, the status, the keys; not the facts nor what a member wrote', async () => {
    const v = person('vera');
    const forged = await mail({ from: v, text: FORGED });
    const { leadId } = forged;
    scripted(FORGED_FACTS);
    await assessStored(forged);
    await aMinuteLater(leadId);
    await mark(forged);
    expect(await leadOf(leadId)).toMatchObject({ status: 'not_a_fit', phone: '+15125550199' });
    expect(await saidOf(leadId)).toEqual(['+15125550199']);
    // A member corrected one of the facts.
    const { store } = await inboxRecords(t.tenantId);
    const { version } = await recordOf(leadId);
    const address = t.lead.fields.address as string;
    await store.update(t.lead.typeId, leadId, {
      expectedVersion: version,
      values: { [address]: '1 Member St' },
    });

    await aMinuteLater(leadId);
    const mine = await genuine(v, 'V-WORDS Do you clean gutters?');
    expect(mine.leadId).toBe(leadId);
    const model = scripted(found(['service', 'clean gutters']));
    await assessStored(mine);
    expect(model.sent()).not.toContain('FORGED-WORDS');
    expect(await leadOf(leadId)).toMatchObject({
      status: 'new',
      service: 'clean gutters',
      // Text on the record, marked as not confirmed (`unconfirmed-facts.test.ts`, TINB4S08d).
      phone: '+15125550199',
      email: v,
      address: '1 Member St',
    });
    expect(await saidOf(leadId)).toEqual([]);
    expect(await assessmentOf(leadId)).toMatchObject({ not_a_fit_code: null });

    // From then on it is assessed as every lead: a fact not found again stays.
    await aMinuteLater(leadId);
    const more = await genuine(v, 'And another thing.');
    scripted(found());
    await assessStored(more);
    expect(await leadOf(leadId)).toMatchObject({ service: 'clean gutters' });
  });

  it('gives nothing when V proves to be there while the model reads them', async () => {
    const v = person('vera');
    const forged = await mail({ from: v, text: FORGED });
    let mine: Written | undefined;
    scripted(FORGED_FACTS, async () => {
      mine ??= await genuine(v, 'V-WORDS Hello.');
    });
    await assessStored(forged);
    expect(await leadOf(forged.leadId)).toMatchObject({ service: null, phone: null });
    expect(await saidOf(forged.leadId)).toEqual([]);
    // The mail of V asks for a run of its own.
    expect(await assessStored(mine as Written)).toEqual({
      again: { afterSeconds: expect.any(Number) },
    });
  });
});

describe('a merge of V with a lead of unproven emails, which a member decides', () => {
  it.each(['kept', 'merged'] as const)(
    'the lead of V is %s: what was said in those emails is on the kept lead only when it was there, V’s own details are',
    async (side) => {
      const [v, w] = [person('vera'), person('work')];
      const forged = await mail({ from: w, text: FORGED });
      scripted(FORGED_FACTS);
      await assessStored(forged);
      expect(await leadOf(forged.leadId)).toMatchObject({ phone: '+15125550199' });
      const mine = await genuine(v, 'V-WORDS Hello.');
      const [keepId, mergeId] =
        side === 'kept' ? [mine.leadId, forged.leadId] : [forged.leadId, mine.leadId];
      await inChange(t.db, async (tx) => {
        const reason: MergeReason = 'member';
        const id = await suggestMerge(tx, {
          leadId: keepId,
          otherLeadId: mergeId,
          reason,
          keyKind: null,
        });
        await startMerge(tx, {
          suggestionId: id as string,
          keepId,
          mergeId,
          decidedBy: newId(),
          strangersConfirmed: true,
        });
      });
      expect(await mergeJobs(keepId, mergeId)).toEqual([['member', 'merged']]);
      // The facts of the kept lead stay, marked as not confirmed (TINB4S08d); none is carried.
      const said =
        side === 'kept'
          ? { service: null, address: null, phone: null }
          : { service: 'paint my shed', address: '9 Evil Rd, Austin 78702', phone: '+15125550199' };
      expect(await leadOf(keepId)).toMatchObject(said);
      expect(await saidOf(keepId)).toEqual([]);

      const model = scripted(found());
      await assess({ leadId: keepId });
      if (model.calls() === 0) {
        await aMinuteLater(keepId);
        await assess({ leadId: keepId });
      }
      expect(model.sent()).toContain('V-WORDS');
      expect(model.sent()).not.toContain('FORGED-WORDS');
      expect(await leadOf(keepId)).toMatchObject(said);
    },
  );
});

// ---------- notices ----------

describe('60 mails from 60 addresses past the limit of the AI', () => {
  let staff: string;

  const run = (m: Written, lastAttempt = false) =>
    runReply({
      ...contextOf(u, INBOX_REPLY_JOB, INBOX_MESSAGE_STORED, {
        conversationId: m.conversationId,
        messageId: m.messageId,
        direction: 'in',
      }),
      lastAttempt,
    });
  interface Told extends Record<string, unknown> {
    id: string;
    kind: string;
    record_id: string | null;
    subject: Record<string, unknown>;
    inbox: boolean;
    email_state: string;
  }
  const told = async () => {
    const all = await rows<Told>(
      u,
      `select id, kind, record_id, subject, inbox, email_state from tenant.notifications
        where tenant_id = $1::uuid and user_id = $2::uuid order by created_at, id`,
      [staff],
    );
    const shown = all.filter((n) => n.inbox);
    return {
      each: shown.filter((n) => n.record_id !== null && n.kind === 'inbox.unanswered'),
      closing: shown.filter((n) => n.record_id === null),
      handoffs: shown.filter((n) => n.kind === 'inbox.handoff').map((n) => n.record_id),
      held: all.filter((n) => !n.inbox),
    };
  };

  beforeAll(async () => {
    staff = await findOrCreateUser(`${unique('m')}@forged-sender.test`);
    await addOrganizationMember(u.tenantId, staff);
    await setUserRoles(u.db, system, staff, [ADMIN_ROLE]);
    limitTo(0);
    scripted(say('Never asked.'));
    const waiting = [...flood];
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let m = waiting.shift(); m; m = waiting.shift()) await run(m);
      }),
    );
  }, 60_000);

  it('staff get 30 notices and one that says 30 more, by email too', async () => {
    expect(new Set(flood.map((m) => m.leadId)).size).toBe(60);
    const { each, closing, handoffs, held } = await told();
    expect([each.length, closing.length, handoffs.length, held.length]).toEqual([30, 1, 0, 30]);
    expect([...each, ...closing].every((n) => n.email_state === 'queued')).toBe(true);
    expect(held.every((n) => n.email_state === 'none')).toBe(true);
    const [notice] = closing as [Told];
    expect(notice.subject).toEqual({
      cause: 'more_messages',
      window: expect.any(String),
      count: 30,
    });
    const text = renderWithAccess(
      { ...notice, actorUserId: null, typeId: null, recordId: null, text: null },
      undefined,
      'en',
      new Map(),
    );
    expect(text.title).toBe('More conversations are waiting for an answer: 30');
    expect(text.body).toContain('30 more did not');
  });

  it('website chats have their own five, and an emergency the model named is told at once', async () => {
    const chat = await direct({ text: 'Hello?' }, u.widget, u);
    limitTo(0);
    scripted(say('Never asked.'));
    await run(chat);
    const after = await told();
    expect(after.each.map((n) => n.record_id)).toContain(chat.conversationId);
    expect(after.closing).toHaveLength(1);

    const urgent = await mail({ from: person('any'), text: 'I smell gas in my house!' }, u);
    limitTo(undefined);
    let calls = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => {
        calls += 1;
        if (calls > 1) throw new Error('the provider is down');
        return callTools({
          name: 'handoff_to_human',
          input: { reason: 'Gas smell.', urgency: 'high' },
        });
      },
    });
    await expect(run(urgent)).rejects.toThrow('the provider is down');
    // The last attempt reaches no model and knows of no emergency.
    await expect(run(urgent, true)).rejects.toThrow('the provider is down');
    const { handoffs, each } = await told();
    expect(handoffs).toEqual([urgent.conversationId]);
    expect(each).toHaveLength(after.each.length);
  });
});
