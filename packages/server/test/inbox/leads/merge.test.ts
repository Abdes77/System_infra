// Merging of leads (step TINB4S04; docs/design/part-36.md 13 L5; QINB.66) and KPI KINB14:
//   - 200 people in 2 tenants, each on 2 to 4 leads of the test channel: after the automatic merges
//     every group whose leads share a key both channels verified is one lead, no pair that shares
//     only a conversation or a widget key is merged, and none with a lead that is won or lost. In
//     `pnpm test` 20 people; with `INBOX_KPI=1` all 200;
//   - a run cut off after each of the steps 1 to 8, and after each record write, is finished by the
//     next one: nothing lost, no record deleted, none written twice; a message that arrives between
//     two steps, or was half stored before the merge, ends on the kept lead;
//   - who decides: what `startMerge` refuses, what a member's dismissal means for a later key, and
//     what a member's merge joins in the scope of the AI (`lead-scope.ts`), and nothing else;
//   - a visitor's typed address never becomes, nor stays, a proven person's;
//   - merged leads leave the list and cannot be answered.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claimCommand, commitChange, type Json, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type RecordRow, type TypePolicy } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { readContext } from '../../../src/inbox/ai/reply/generate.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { ingestHooks, ingestStaged } from '../../../src/inbox/ingest.ts';
import { registerInboxJobs } from '../../../src/inbox/jobs.ts';
import { leadScope } from '../../../src/inbox/lead-scope.ts';
import { bindLeads, type LeadBinding, type LeadMap } from '../../../src/inbox/leads/binding.ts';
import {
  INBOX_LEADS_MERGE_JOB,
  mergeSuggested,
  registerLeadJobs,
} from '../../../src/inbox/leads/jobs.ts';
import { reasonOf, recordConversationKeys, suggestMerge } from '../../../src/inbox/leads/match.ts';
import {
  betweenStrangers,
  mergeHooks,
  mergeLeads,
  type StartMerge,
  startMerge,
} from '../../../src/inbox/leads/merge.ts';
import { leadTimeline, listLeads, replyConversation } from '../../../src/inbox/leads.ts';
import { type LeadKey, resolveLead } from '../../../src/inbox/leads-resolve.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { sweepInbox } from '../../../src/inbox/sweep.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import { testApp } from '../../../src/testing.ts';
import { answer, crmWorkspace } from '../../procedures/support.ts';
import { settingsWith } from '../ai/fixtures.ts';
import {
  addChannel,
  fieldValue,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  recordsOf,
  removeKpiRows,
  rows,
  testMessage,
  unique,
} from '../support.ts';

const FULL = process.env.INBOX_KPI === '1';
/** KINB14's people, half of them in each of the two tenants. */
const PEOPLE = FULL ? 200 : 20;
const WORKERS = 4;

const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const system = { userId: null, staffId: null, requestId: 'inbox-merge-test' };

interface MergeTenant extends InboxTenant {
  lead: LeadBinding;
  test: StageChannel;
  widget: StageChannel;
}

let a: MergeTenant;
let b: MergeTenant;
/** The tenants of KINB14. */
let kpi: [MergeTenant, MergeTenant];
const made: string[] = [];

async function mergeTenant(): Promise<MergeTenant> {
  const t = await inboxTenant('inmerge');
  made.push(t.tenantId);
  const lead = await bindLeads(t.db, system, t.schema, leadMap);
  return { ...t, lead, test: await addChannel(t, 'test'), widget: await addChannel(t, 'widget') };
}

beforeAll(async () => {
  resetJobs();
  registerInboxJobs();
  const four = await Promise.all([1, 2, 3, 4].map(() => mergeTenant()));
  [a, b] = four as [MergeTenant, MergeTenant];
  kpi = four.slice(2) as [MergeTenant, MergeTenant];
  await runJobsUntilIdle({ tenantIds: made });
}, 120_000);

// The seams are named once for the process and the tests below run side by side, so each test hooks
// its own suggestion, record or message.
const onStep = new Map<string, (step: number) => unknown>();
const onWrite = new Map<string, (step: number, recordId: string) => unknown>();
const onIngest = new Map<string, (step: number) => unknown>();
mergeHooks.afterStep = (step, suggestionId) => onStep.get(suggestionId)?.(step);
mergeHooks.afterWrite = (step, recordId) => onWrite.get(recordId)?.(step, recordId);
ingestHooks.afterStep = (step, messageId) => onIngest.get(messageId)?.(step);

afterAll(async () => {
  mergeHooks.afterStep = null;
  mergeHooks.afterWrite = null;
  ingestHooks.afterStep = null;
  await closeJobsHarness();
  resetJobs();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [made]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [made]);
  });
  if (FULL) expect(await removeKpiRows(kpi.map((t) => t.tenantId))).toBe(0);
}, 120_000);

/** The inbox's system store of a tenant, built once: its configuration does not change here. */
const stores = new Map<string, ReturnType<typeof inboxRecords>>();
function recordsIn(t: InboxTenant): ReturnType<typeof inboxRecords> {
  const known = stores.get(t.tenantId);
  if (known) return known;
  const made = inboxRecords(t.tenantId);
  stores.set(t.tenantId, made);
  return made;
}
const schemaOf = (t: InboxTenant) => ({ schemaOf: async () => t.schema });

// ---------- people and their messages ----------

const address = () => `${unique('p')}@merge.test`;
let line = 0;
/** A valid number no other call answers. */
const number = () => {
  line += 1;
  return `+1512${555 + Math.floor(line / 10_000)}${String(line % 10_000).padStart(4, '0')}`;
};

interface Written {
  from: string;
  messageId: string;
  conversationId: string;
  identityId: string;
  leadId: string;
}

/** Stages a message of the test channel, or of a website visitor who typed its email and phone. */
async function stage(t: MergeTenant, input: MessageInput, channel = t.test) {
  const message = { ...testMessage(input), channel: channel.kind } as NormalizedInbound;
  const { messageId } = await stageInbound(t.db, channel, message);
  return { messageId, from: message.sender.externalId };
}

/** Where a stored message is. */
async function whereIs(t: MergeTenant, messageId: string, from = ''): Promise<Written> {
  const [row] = await rows<{ conversation_id: string; identity_id: string; lead_id: string }>(
    t,
    `select m.conversation_id, i.id as identity_id, i.lead_id
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!row) throw new Error('the message is not stored');
  return {
    from,
    messageId,
    conversationId: row.conversation_id,
    identityId: row.identity_id,
    leadId: row.lead_id,
  };
}

async function write(t: MergeTenant, input: MessageInput, channel = t.test): Promise<Written> {
  const { messageId, from } = await stage(t, input, channel);
  await ingestStaged(jobContext(t, messageId), schemaOf(t));
  return whereIs(t, messageId, from);
}
const visit = (t: MergeTenant, input: MessageInput) => write(t, input, t.widget);

/**
 * A person of the test channel as the ingest leaves them after one message, but written directly (a
 * quarter of the time): the records through the inbox's store, then the rows. For the tests of the
 * merge itself; whatever is about the ingest, and every website visitor, is written for real.
 */
async function seeded(
  t: MergeTenant,
  input: { email?: string; phone?: string; name: string; text?: string; unread?: number },
): Promise<Written> {
  const { store, bindings } = await recordsIn(t);
  const [identityId, leadId, conversationId, messageId] = [newId(), newId(), newId(), newId()];
  const from = unique('seeded-');
  const l = bindings.lead.fields;
  const c = bindings.inbox_conversation.fields;
  const at = new Date().toISOString();
  const { email, phone, name } = input;
  await store.create(bindings.lead.typeId, {
    id: leadId,
    values: {
      [l.name]: name,
      [l.channels]: ['test'],
      ...(email ? { [l.email]: email } : {}),
      ...(phone ? { [l.phone]: phone } : {}),
      [l.last_message_at]: at,
      [l.last_message_preview]: `from ${name}`,
      [l.last_channel]: 'test',
    },
  });
  await store.create(bindings.inbox_conversation.typeId, {
    id: conversationId,
    values: { [c.subject]: name, [c.channel]: 'test', [c.status]: 'open', [c.lead]: leadId },
  });
  const m = bindings.inbox_message.fields;
  if (input.text) {
    await store.create(bindings.inbox_message.typeId, {
      id: messageId,
      values: {
        [m.conversation]: conversationId,
        [m.direction]: 'in',
        [m.author]: 'customer',
        [m.sent_at]: at,
        [m.kind]: 'text',
        [m.body]: input.text,
      },
    });
  }
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_identities
         (tenant_id, id, channel_id, external_id, channel_kind, display_name, email, phone, lead_id,
          lead_type_id, lead_command_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'test', $5, $6, $7, $8::uuid, $9::uuid, $10::uuid)`,
      [
        tx.tenantId,
        identityId,
        t.test.id,
        from,
        name,
        email ?? null,
        phone ?? null,
        leadId,
        bindings.lead.typeId,
        newId(),
      ],
    );
    await tx.query(
      `insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id, source)
       values ($1::uuid, $2, $3, $4::uuid, $5::uuid, 'channel')`,
      [tx.tenantId, email ? 'email' : 'phone', email ?? phone ?? '', identityId, leadId],
    );
    await tx.query(
      `insert into tenant.inbox_threads
         (tenant_id, conversation_id, type_id, channel_id, identity_id, message_seq,
          last_inbound_at, last_message_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 1, $6::timestamptz, $6::timestamptz)`,
      [tx.tenantId, conversationId, bindings.inbox_conversation.typeId, t.test.id, identityId, at],
    );
    await tx.query(
      `insert into tenant.inbox_lead_state
         (tenant_id, lead_id, type_id, unread_count, last_inbound_at, last_message_at)
       values ($1::uuid, $2::uuid, $3::uuid, $5, $4::timestamptz, $4::timestamptz)`,
      [tx.tenantId, leadId, bindings.lead.typeId, at, input.unread ?? 1],
    );
  });
  return { from, messageId, conversationId, identityId, leadId };
}

interface Suggestion extends Record<string, unknown> {
  id: string;
  lead_id: string;
  other_lead_id: string;
  reason: string;
  state: string;
  keep_lead_id: string | null;
  decided_by: string | null;
  merge_cursor: Record<string, unknown>;
}
const suggestionsOf = (t: MergeTenant, ...leadIds: string[]) =>
  rows<Suggestion>(
    t,
    `select id, lead_id, other_lead_id, reason, state, keep_lead_id, decided_by, merge_cursor
       from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and (lead_id = any($2::uuid[]) or other_lead_id = any($2::uuid[]))
      order by created_at, id`,
    [leadIds],
  );
async function suggestionOf(t: MergeTenant, x: string, y: string, reason?: string) {
  const found = (await suggestionsOf(t, x)).filter(
    (s) =>
      [s.lead_id, s.other_lead_id].includes(y) && (reason === undefined || s.reason === reason),
  );
  expect(found).toHaveLength(1);
  return found[0] as Suggestion;
}

/** A job context of `inbox.leads.merge` (or of the sweep, without an event). */
function contextOf(t: InboxTenant, payload?: Json): JobContext {
  const eventId = newId();
  return {
    job: INBOX_LEADS_MERGE_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    ...(payload === undefined
      ? {}
      : {
          event: {
            id: eventId,
            topic: `job.${INBOX_LEADS_MERGE_JOB}`,
            payload,
            createdAt: new Date(),
          },
        }),
    idempotencyKey: `${INBOX_LEADS_MERGE_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}
const runJob = (t: InboxTenant, suggestionId: string) =>
  mergeSuggested(contextOf(t, { suggestionId }), schemaOf(t));
/** The job's first run starts the merge, the second does it. */
async function mergeByJob(t: InboxTenant, suggestionId: string) {
  await runJob(t, suggestionId);
  await runJob(t, suggestionId);
}

const start = (t: InboxTenant, input: StartMerge) => inChange(t.db, (tx) => startMerge(tx, input));
/** A member merges two leads, to its end; the suggestion. */
async function memberMerge(t: MergeTenant, input: Omit<StartMerge, 'decidedBy'>) {
  const { suggestionId } = await start(t, { ...input, decidedBy: newId() });
  expect(await mergeLeads(t.db, system, input.keepId, input.mergeId)).toEqual({ state: 'merged' });
  return suggestionId;
}
const refusal = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (e) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).issues[0]?.code;
};

/** The merge events of a suggestion in the outbox. */
const eventsOf = async (t: InboxTenant, suggestionId: string) =>
  (
    await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload ->> 'suggestionId' = $3`,
      [`job.${INBOX_LEADS_MERGE_JOB}`, suggestionId],
    )
  )[0]?.n ?? 0;

// ---------- records and state ----------

async function leadRecord(t: InboxTenant, id: string): Promise<RecordRow> {
  const { store, bindings } = await recordsIn(t);
  const row = await store.get(bindings.lead.typeId, id);
  if (!row) throw new Error('the lead record is gone');
  return row;
}
async function setLead(t: MergeTenant, id: string, values: Record<string, unknown>) {
  const { store, bindings } = await recordsIn(t);
  const { version } = await leadRecord(t, id);
  await store.update(bindings.lead.typeId, id, {
    expectedVersion: version,
    values: values as RecordRow['values'],
  });
}
const setStatus = (t: MergeTenant, id: string, status: string | null) =>
  setLead(t, id, { [t.lead.statusFieldId]: status });
const contactOf = async (t: MergeTenant, id: string) => {
  const row = await leadRecord(t, id);
  return {
    email: fieldValue(t, 'lead', row, 'email'),
    phone: fieldValue(t, 'lead', row, 'phone'),
  };
};
const conversationLead = async (t: InboxTenant, id: string) => {
  const { store, bindings } = await recordsIn(t);
  const row = await store.get(bindings.inbox_conversation.typeId, id);
  return { row, lead: fieldValue(t, 'inbox_conversation', row ?? undefined, 'lead') };
};
/** How often `field` of a record was written. */
async function writesOf(t: InboxTenant, typeId: string, id: string, field: string) {
  const { store } = await recordsIn(t);
  const { entries } = await store.history(typeId, id, { limit: 100 });
  return entries.filter((entry) => field in entry.changes).length;
}
const unreadOf = async (t: InboxTenant, leadId: string) =>
  Number(
    (
      await rows<{ unread_count: number }>(
        t,
        `select unread_count from tenant.inbox_lead_state
          where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [leadId],
      )
    )[0]?.unread_count ?? 0,
  );
/** Everything of the inbox that still points at a lead. */
const pointingAt = async (t: InboxTenant, leadId: string) => {
  const [row] = await rows<Record<string, number>>(
    t,
    `select (select count(*)::int from tenant.inbox_identities
              where tenant_id = $1::uuid and lead_id = $2::uuid) as identities,
            (select count(*)::int from tenant.inbox_identity_keys
              where tenant_id = $1::uuid and lead_id = $2::uuid) as keys,
            (select count(*)::int from tenant.inbox_lead_assessments
              where tenant_id = $1::uuid and lead_id = $2::uuid) as assessments`,
    [leadId],
  );
  return row;
};
const confirmationsOf = (t: InboxTenant, suggestionId: string) =>
  rows<{ identity_id: string; from_lead_id: string }>(
    t,
    `select identity_id, from_lead_id from tenant.inbox_identity_confirmations
      where tenant_id = $1::uuid and suggestion_id = $2::uuid order by identity_id`,
    [suggestionId],
  );

/** `x` proves further keys on its channel: what step 2 of the ingest does with them. */
const prove = (t: MergeTenant, x: Written, keys: LeadKey[]) =>
  inChange(t.db, async (tx) => {
    const lead = await resolveLead(tx, t.test, { id: x.identityId, leadId: x.leadId }, keys);
    for (const other of lead.others) {
      await suggestMerge(tx, {
        leadId: lead.leadId,
        otherLeadId: other.leadId,
        reason: reasonOf(other),
        keyKind: other.keyKind,
      });
    }
  });

/** One person on two leads: `x` proved an address, `y` a number, then `x` that number too. */
async function split(t: MergeTenant) {
  const [email, phone] = [address(), number()];
  const x = await seeded(t, { email, name: 'Xenia' });
  const y = await seeded(t, { phone, name: 'Yann', unread: 2 });
  await prove(t, x, [{ kind: 'phone', value: phone }]);
  const suggestion = await suggestionOf(t, x.leadId, y.leadId, 'shared_channel_key');
  return { x, y, email, phone, suggestion };
}
type Split = Awaited<ReturnType<typeof split>>;

/** The end every merge of a `split` has, however often it was cut off: `more` later messages. */
async function expectMerged(t: MergeTenant, { x, y, phone, suggestion }: Split, more = 0) {
  const [row] = (await suggestionsOf(t, x.leadId)).filter((s) => s.id === suggestion.id);
  expect(row).toMatchObject({ state: 'merged', keep_lead_id: x.leadId, merge_cursor: {} });
  expect(await pointingAt(t, y.leadId)).toEqual({ identities: 0, keys: 0, assessments: 0 });
  expect(await pointingAt(t, x.leadId)).toMatchObject({ identities: 2, keys: 3 });
  expect([await unreadOf(t, x.leadId), await unreadOf(t, y.leadId)]).toEqual([3 + more, 0]);
  const { bindings } = await recordsIn(t);
  const conversation = bindings.inbox_conversation;
  expect((await conversationLead(t, x.conversationId)).lead).toBe(x.leadId);
  expect((await conversationLead(t, y.conversationId)).lead).toBe(x.leadId);
  // Created with it, moved once.
  const moved = [conversation.typeId, y.conversationId, conversation.fields.lead] as const;
  expect(await writesOf(t, ...moved)).toBe(2);
  // Both leads are there still; the kept one was filled and the merged one marked once.
  const [kept, merged] = [await leadRecord(t, x.leadId), await leadRecord(t, y.leadId)];
  expect(kept.values[t.lead.statusFieldId]).toBe('new');
  expect(fieldValue(t, 'lead', kept, 'phone')).toBe(phone);
  expect(merged.values[t.lead.statusFieldId]).toBe('merged');
  expect(merged.values[t.lead.fields.mergedInto]).toBe(x.leadId);
  for (const [id, field] of [
    [x.leadId, bindings.lead.fields.phone],
    [y.leadId, t.lead.fields.mergedInto],
  ] as const) {
    expect(await writesOf(t, bindings.lead.typeId, id, field)).toBe(1);
  }
  expect(await confirmationsOf(t, suggestion.id)).toEqual([]);
}

class Crash extends Error {}

// ---------- KINB14 ----------

/** On how many leads the `k`th person of a tenant is: as often 2 as 3 as 4; fewer of 4 in short. */
const sizeOf = (k: number): number => (FULL ? 2 + (k % 3) : ([2, 2, 3, 2, 2, 4][k % 6] as number));

/** Runs `fn` for each item, `WORKERS` at a time. */
async function each<T>(items: readonly T[], fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}

type Sharing = 'verified' | 'conversation' | 'widget' | 'closed';
interface Person {
  t: MergeTenant;
  sharing: Sharing;
  /** The leads in the order they were made, one identity each. */
  leads: Written[];
  /** The lead that is won or lost, never merged by itself. */
  closed: string | null;
  messages: number;
}

/** A person on `size` leads which share only keys of the kind `sharing` says. */
async function splitPerson(t: MergeTenant, sharing: Sharing, size: number): Promise<Person> {
  const leads: Written[] = [];
  const emails: string[] = [];
  const phones: string[] = [];
  let messages = 0;
  if (sharing === 'widget') {
    // A visitor types every key first; who proves one of them later gets a lead of their own.
    const from = unique('w');
    emails.push(address(), address());
    const phone = number();
    leads.push(await visit(t, { from, email: emails[0], phone }));
    await visit(t, { from, email: emails[1], phone });
    messages += 2;
    for (const key of [{ phone }, { email: emails[0] }, { email: emails[1] }].slice(0, size - 1)) {
      leads.push(await write(t, key));
      messages += 1;
    }
    return { t, sharing, leads, closed: null, messages };
  }
  // The leads, one key each: address, number, address, number.
  for (let i = 0; i < size; i++) {
    const [email, phone] = i % 2 === 0 ? [address(), null] : [null, number()];
    if (email) emails.push(email);
    if (phone) phones.push(phone);
    leads.push(await write(t, { email, phone, name: `Person ${i}` }));
    messages += 1;
  }
  const [first, second, third] = leads as [Written, Written, Written?];
  if (sharing === 'conversation') {
    await inChange(t.db, (tx) =>
      recordConversationKeys(tx, {
        leadId: first.leadId,
        identityId: first.identityId,
        keys: [
          ...emails.slice(1).map((value) => ({ kind: 'email' as const, value })),
          ...phones.map((value) => ({ kind: 'phone' as const, value })),
        ],
      }),
    );
    return { t, sharing, leads, closed: null, messages };
  }
  // The third writes from the fourth's number, then the first with the second's and the third's.
  if (third && phones[1]) {
    await write(t, { from: third.from, email: emails[1], phone: phones[1] });
    messages += 1;
  }
  await write(t, { from: first.from, email: emails[1] ?? emails[0], phone: phones[0] });
  messages += 1;
  if (sharing === 'closed') {
    await setStatus(t, second.leadId, size % 2 === 0 ? 'won' : 'lost');
    return { t, sharing, leads, closed: second.leadId, messages };
  }
  return { t, sharing, leads, closed: null, messages };
}

/**
 * The merges the tenants' messages queued are due now; answers the seconds each was due after its
 * event. The other events of those messages were handled directly.
 */
const hurry = (tenantIds: string[]) =>
  withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[]) and topic <> $2', [
      tenantIds,
      `job.${INBOX_LEADS_MERGE_JOB}`,
    ]);
    const due = await c.query<{ wait: number }>(
      `select extract(epoch from run_at - created_at)::float8 as wait from jobs.due
        where tenant_id = any($1::uuid[])`,
      [tenantIds],
    );
    await c.query('update jobs.due set run_at = now() where tenant_id = any($1::uuid[])', [
      tenantIds,
    ]);
    return due;
  });

describe.concurrent(`merging (KINB14${FULL ? '' : ', short form'})`, () => {
  it('every group with a key verified on both sides is one lead, no other pair is merged, no record is deleted', async () => {
    const people: Person[] = [];
    const sharingOf = (p: number): Sharing => {
      const tenth = Math.floor(p / 2) % 10;
      return tenth === 0
        ? 'conversation'
        : tenth === 1
          ? 'widget'
          : tenth === 2
            ? 'closed'
            : 'verified';
    };
    await each(
      Array.from({ length: PEOPLE }, (_, p) => p),
      async (p) => {
        const size = sizeOf(Math.floor(p / 2));
        people.push(await splitPerson(kpi[p % 2] as MergeTenant, sharingOf(p), size));
      },
    );
    expect(people).toHaveLength(PEOPLE);
    const leadCount = async (t: MergeTenant) => (await recordsOf(t, 'lead')).length;
    const before = await Promise.all(kpi.map(leadCount));

    // Queued by the ingest itself, 30 seconds after the message; nothing else is left to run.
    const tenantIds = kpi.map((t) => t.tenantId);
    const due = await hurry(tenantIds);
    expect(due.length).toBeGreaterThan(0);
    for (const { wait } of due) expect(Number(wait)).toBeGreaterThan(5);
    const started = Date.now();
    const ran = await runJobsUntilIdle({ tenantIds, maxPasses: 20_000 });
    const tookMs = Date.now() - started;
    const runs = ran.filter((r) => r.job === INBOX_LEADS_MERGE_JOB);
    expect(runs.length).toBeGreaterThan(0);
    expect(new Set(runs.map((r) => r.outcome))).toEqual(new Set(['done']));
    expect(await Promise.all(kpi.map(leadCount))).toEqual(before);

    let oneLead = 0;
    let wrong = 0;
    let closedMerged = 0;
    let mergedLeads = 0;
    await each(people, async ({ t, sharing, leads, closed, messages }) => {
      const ids = leads.map((l) => l.leadId);
      expect(new Set(ids).size).toBe(leads.length);
      const now = await rows<{ id: string; lead_id: string }>(
        t,
        `select id, lead_id from tenant.inbox_identities
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [leads.map((l) => l.identityId)],
      );
      const leadNow = new Map(now.map((r) => [r.id, r.lead_id]));
      if (sharing === 'conversation' || sharing === 'widget') {
        if (leads.some((l) => leadNow.get(l.identityId) !== l.leadId)) wrong += 1;
        const states = (await suggestionsOf(t, ...ids)).map((s) => s.state);
        expect(states.length).toBeGreaterThan(0);
        expect(new Set(states)).toEqual(new Set(['open']));
        return;
      }
      const joined = leads.filter((l) => l.leadId !== closed);
      const kept = joined[0]?.leadId as string;
      if (joined.every((l) => leadNow.get(l.identityId) === kept)) oneLead += 1;
      if (closed) {
        const own = leads.find((l) => l.leadId === closed) as Written;
        const row = await leadRecord(t, closed);
        const intact = ['won', 'lost'].includes(String(row.values[t.lead.statusFieldId]));
        if (leadNow.get(own.identityId) !== closed || !intact) closedMerged += 1;
      }
      const unread = await Promise.all(leads.map((l) => unreadOf(t, l.leadId)));
      expect(unread.reduce((sum, n) => sum + n, 0)).toBe(messages);
      for (const l of joined) {
        expect((await conversationLead(t, l.conversationId)).lead).toBe(kept);
        if (l.leadId === kept) continue;
        mergedLeads += 1;
        expect(await unreadOf(t, l.leadId)).toBe(0);
        // Where it went, over the leads that were merged later themselves.
        let at = l.leadId;
        for (let hop = 0; at !== kept && hop < 4; hop++) {
          const { values } = await leadRecord(t, at);
          expect(values[t.lead.statusFieldId]).toBe('merged');
          at = String(values[t.lead.fields.mergedInto]);
        }
        expect(at).toBe(kept);
      }
    });
    const groups = people.filter((p) => p.sharing === 'verified' || p.sharing === 'closed').length;
    console.log(
      `KINB14 people=${PEOPLE} groups=${groups} one_lead=${oneLead} merged_leads=${mergedLeads} ` +
        `weak_pairs_merged=${wrong} closed_merged=${closedMerged} merge_runs=${runs.length} ` +
        `took_ms=${tookMs}`,
    );
    expect({ oneLead, wrong, closedMerged }).toEqual({
      oneLead: groups,
      wrong: 0,
      closedMerged: 0,
    });
  }, 600_000);
});

// ---------- cut off and resumed ----------

describe.concurrent('a run that is cut off', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8] as const)(
    'after step %i is finished by the next one, and a message between the steps is on the kept lead',
    async (step) => {
      const person = await split(a);
      const { x, y, phone, suggestion } = person;
      await runJob(a, suggestion.id);
      let cut = false;
      onStep.set(suggestion.id, async (at) => {
        if (at !== step || cut) return;
        cut = true;
        await write(a, { from: y.from, phone, name: 'Yann', text: `between, after ${step}` });
        throw new Crash();
      });
      await expect(runJob(a, suggestion.id)).rejects.toThrow(Crash);
      await runJob(a, suggestion.id);
      expect(cut).toBe(true);
      await expectMerged(a, person, 1);
      // Again, after the end: nothing.
      const versions = [await leadRecord(a, x.leadId), await leadRecord(a, y.leadId)];
      await runJob(a, suggestion.id);
      expect([await leadRecord(a, x.leadId), await leadRecord(a, y.leadId)]).toEqual(versions);
    },
  );

  it('after each record write, before the cursor moves on, writes none of them twice', async () => {
    const person = await split(a);
    await runJob(a, person.suggestion.id);
    const seen: string[] = [];
    const { x, y } = person;
    for (const record of [x.leadId, y.leadId, x.conversationId, y.conversationId]) {
      onWrite.set(record, (step, id) => {
        const at = `${step}:${id}`;
        if (seen.includes(at)) return;
        seen.push(at);
        throw new Crash();
      });
    }
    for (let i = 0; i < 3; i++) {
      await expect(runJob(a, person.suggestion.id)).rejects.toThrow(Crash);
    }
    await runJob(a, person.suggestion.id);
    expect(seen).toEqual([`3:${y.conversationId}`, `6:${x.leadId}`, `6:${y.leadId}`]);
    await expectMerged(a, person);
  });

  it('a command used before a restore, whose version is gone, is no write: it is made under a new one', async () => {
    const person = await split(a);
    const { x, y, suggestion } = person;
    const { bindings } = await recordsIn(a);
    // As the restore of a tenant leaves it: the command is in the cursor and known, its version gone.
    const useUp = (id: string, commandId: unknown) =>
      inChange(a.db, (tx) =>
        claimCommand(tx, {
          commandId: commandId as string,
          actor: system,
          action: 'record.update',
          object: { kind: 'record', id },
        }),
      );
    const cutAfter = async (step: number) => {
      onStep.set(suggestion.id, (at) => {
        if (at === step) throw new Crash();
      });
      await expect(runJob(a, suggestion.id)).rejects.toThrow(Crash);
      onStep.delete(suggestion.id);
      return (await suggestionOf(a, x.leadId, y.leadId)).merge_cursor;
    };
    await runJob(a, suggestion.id);
    expect(await cutAfter(2)).toMatchObject({ step: 3 });
    const move = newId();
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_merge_suggestions
            set merge_cursor = merge_cursor || jsonb_build_object('conversations', $3::jsonb)
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, suggestion.id, JSON.stringify({ [y.conversationId]: move })],
      ),
    );
    await useUp(y.conversationId, move);
    const cursor = await cutAfter(5);
    expect((await conversationLead(a, y.conversationId)).lead).toBe(x.leadId);
    await useUp(x.leadId, cursor.fill);
    await useUp(y.leadId, cursor.mark);
    await runJob(a, suggestion.id);
    await expectMerged(a, person);
    // Each was made under a command of its own that nobody had used.
    const commands = await rows<{ command_id: string }>(
      a,
      `select command_id from tenant.record_versions
        where tenant_id = $1::uuid and record_id = any($2::uuid[]) and type_id = any($3::uuid[])
          and version > 1 and command_id is not null`,
      [
        [x.leadId, y.leadId, y.conversationId],
        [bindings.lead.typeId, bindings.inbox_conversation.typeId],
      ],
    );
    expect(commands).toHaveLength(3);
    for (const id of [move, cursor.fill, cursor.mark]) {
      expect(commands.map((c) => c.command_id)).not.toContain(id);
    }
  });

  it('a command used by an earlier run is not written again over what a member changed since', async () => {
    const person = await split(a);
    const { x, y, suggestion } = person;
    await runJob(a, suggestion.id);
    // The run dies after the merged lead was marked; a member makes it a new lead again meanwhile.
    onWrite.set(y.leadId, () => {
      throw new Crash();
    });
    await expect(runJob(a, suggestion.id)).rejects.toThrow(Crash);
    onWrite.delete(y.leadId);
    await setStatus(a, y.leadId, 'new');
    const { version } = await leadRecord(a, y.leadId);
    await runJob(a, suggestion.id);
    expect(await suggestionOf(a, x.leadId, y.leadId)).toMatchObject({ state: 'merged' });
    expect(await leadRecord(a, y.leadId)).toMatchObject({ version });
  });

  it('two runs at once: the later one takes over, the other writes nothing more', async () => {
    const person = await split(a);
    const { x, y, suggestion } = person;
    await runJob(a, suggestion.id);
    let inner: unknown;
    onStep.set(suggestion.id, async (step) => {
      if (step !== 3 || inner) return;
      inner = 'running';
      inner = await mergeLeads(a.db, system, x.leadId, y.leadId);
    });
    const outer = await mergeLeads(a.db, system, x.leadId, y.leadId);
    expect([outer, inner]).toEqual([{ state: 'none' }, { state: 'merged' }]);
    await expectMerged(a, person);

    const both = await split(a);
    await runJob(a, both.suggestion.id);
    await Promise.all([1, 2, 3].map(() => runJob(a, both.suggestion.id)));
    await runJob(a, both.suggestion.id);
    await expectMerged(a, both);
  });

  it('a run out of time goes on in the next one', async () => {
    const person = await split(a);
    await runJob(a, person.suggestion.id);
    const context = () => contextOf(a, { suggestionId: person.suggestion.id });
    let runs = 0;
    const noTime = { ...schemaOf(a), budgetMs: 0 };
    while ((await mergeSuggested(context(), noTime)) !== undefined) runs += 1;
    // One step a run: each answers `again` but the last.
    expect(runs).toBeGreaterThanOrEqual(7);
    await expectMerged(a, person);
  });

  it.each([2, 3, 4] as const)(
    'a message half stored (step %i) while the whole merge runs ends on the kept lead',
    async (step) => {
      const person = await split(a);
      const { x, y, phone, suggestion } = person;
      const { messageId } = await stage(a, { from: y.from, phone, text: 'half way' });
      let merged = false;
      onIngest.set(messageId, async (at) => {
        if (at !== step || merged) return;
        merged = true;
        await mergeByJob(a, suggestion.id);
      });
      await ingestStaged(jobContext(a, messageId), schemaOf(a));
      expect(merged).toBe(true);
      expect((await whereIs(a, messageId)).leadId).toBe(x.leadId);
      await expectMerged(a, person, 1);
      const kept = await leadRecord(a, x.leadId);
      expect(fieldValue(a, 'lead', kept, 'last_message_preview')).toBe('half way');
    },
  );

  it("a conversation an ingest made for the merged lead after the merge's step 3 follows it; one a member moved does not", async () => {
    const person = await split(a);
    const { x, y, phone, suggestion } = person;
    const { store, bindings } = await recordsIn(a);
    const { typeId, fields } = bindings.inbox_conversation;
    const nameLead = async (conversationId: string, leadId: string) => {
      const { row } = await conversationLead(a, conversationId);
      await store.update(typeId, conversationId, {
        expectedVersion: (row as RecordRow).version,
        values: { [fields.lead]: leadId },
      });
    };
    const { messageId } = await stage(a, { from: y.from, phone, text: 'cut off' });
    onIngest.set(messageId, (at) => {
      if (at === 3) throw new Crash();
    });
    await expect(ingestStaged(jobContext(a, messageId), schemaOf(a))).rejects.toThrow(Crash);
    onIngest.delete(messageId);
    await mergeByJob(a, suggestion.id);
    // As if the record had been written only now, with the lead read before the merge.
    await nameLead(y.conversationId, y.leadId);
    await ingestStaged(jobContext(a, messageId), schemaOf(a));
    expect((await conversationLead(a, y.conversationId)).lead).toBe(x.leadId);
    expect(await unreadOf(a, x.leadId)).toBe(4);

    const other = await seeded(a, { email: address(), name: 'Other' });
    await nameLead(y.conversationId, other.leadId);
    await write(a, { from: y.from, phone, text: 'one more' });
    expect((await conversationLead(a, y.conversationId)).lead).toBe(other.leadId);
    expect(await unreadOf(a, x.leadId)).toBe(5);
  });

  it('a conversation a member gave the merged lead goes with it, not to the lead of who writes there', async () => {
    const person = await split(a);
    const { x, y, suggestion } = person;
    const phone = number();
    const writer = await seeded(a, { phone, name: 'Writer' });
    const { store, bindings } = await recordsIn(a);
    const { typeId, fields } = bindings.inbox_conversation;
    const { row } = await conversationLead(a, writer.conversationId);
    await store.update(typeId, writer.conversationId, {
      expectedVersion: (row as RecordRow).version,
      values: { [fields.lead]: y.leadId },
    });
    const says = (text: string) => write(a, { from: writer.from, phone, text });
    const placed = async () => (await conversationLead(a, writer.conversationId)).lead;
    await runJob(a, suggestion.id);
    const crashAfter = (step: number) =>
      onStep.set(suggestion.id, (at) => {
        if (at === step) throw new Crash();
      });
    // Under way, nothing moved yet: it stays where the member put it.
    crashAfter(1);
    await expect(runJob(a, suggestion.id)).rejects.toThrow(Crash);
    await says('one');
    expect(await placed()).toBe(y.leadId);
    // The identities have moved, the conversations not yet: it goes where the merged lead went.
    crashAfter(2);
    await expect(runJob(a, suggestion.id)).rejects.toThrow(Crash);
    await says('two');
    expect(await placed()).toBe(x.leadId);
    onStep.delete(suggestion.id);
    await runJob(a, suggestion.id);
    await expectMerged(a, person);
    await says('three');
    expect(await placed()).toBe(x.leadId);
    expect(await unreadOf(a, writer.leadId)).toBe(4);
  });

  it('a value the kept lead may not take, a unique one the merged lead holds, stays there and does not stop the merge', async () => {
    const { x, y, phone, suggestion } = await split(a);
    const phoneField = a.bindings.lead.fields.phone;
    const addressField = a.lead.fields.address as string;
    await setLead(a, y.leadId, { [addressField]: 'Elm Street 2' });
    // The workspace made the phone unique: the state row, and the key of the lead that has it.
    const schema = {
      ...a.schema,
      types: a.schema.types.map((type) =>
        type.id === a.lead.typeId
          ? {
              ...type,
              fields: type.fields.map((f) => (f.id === phoneField ? { ...f, unique: true } : f)),
            }
          : type,
      ),
    };
    await inChange(a.db, async (tx) => {
      await tx.query(
        `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state)
         values ($1::uuid, $2::uuid, $3::uuid, 'active')`,
        [tx.tenantId, phoneField, a.lead.typeId],
      );
      await tx.query(
        `insert into tenant.record_unique_keys (tenant_id, field_id, value_hash, type_id, record_id)
         values ($1::uuid, $2::uuid, encode(sha256(convert_to($3, 'UTF8')), 'hex'), $4::uuid, $5::uuid)`,
        [tx.tenantId, phoneField, phone, a.lead.typeId, y.leadId],
      );
    });
    const run = () =>
      mergeSuggested(contextOf(a, { suggestionId: suggestion.id }), {
        schemaOf: async () => schema,
      });
    await run();
    await run();
    expect(await suggestionOf(a, x.leadId, y.leadId)).toMatchObject({ state: 'merged' });
    const [kept, merged] = [await leadRecord(a, x.leadId), await leadRecord(a, y.leadId)];
    expect(kept.values[phoneField]).toBeUndefined();
    expect(merged.values[phoneField]).toBe(phone);
    expect(kept.values[addressField]).toBe('Elm Street 2');
    expect(merged.values[a.lead.statusFieldId]).toBe('merged');
    // Nor does it keep the person's next message out, which would fill it again.
    const next = await stage(a, { from: y.from, phone, text: 'next' });
    await ingestStaged(jobContext(a, next.messageId), { schemaOf: async () => schema });
    expect((await whereIs(a, next.messageId)).leadId).toBe(x.leadId);
    const after = (await leadRecord(a, x.leadId)).values;
    expect(after[phoneField]).toBeUndefined();
    expect(after[a.bindings.lead.fields.last_message_preview]).toBe('next');
  });

  it('the merged lead got something after step 2: steps 2 to 6 run again', async () => {
    const person = await split(a);
    const { x, y, suggestion } = person;
    await runJob(a, suggestion.id);
    const identityId = newId();
    const steps: number[] = [];
    onStep.set(suggestion.id, async (step) => {
      steps.push(step);
      if (steps.length !== 6) return;
      // An identity that resolved the merged lead by a key step 2 did not see yet.
      await inChange(a.db, async (tx) => {
        await tx.query(
          `insert into tenant.inbox_identities
             (tenant_id, id, channel_id, external_id, channel_kind, lead_id, lead_type_id)
           values ($1::uuid, $2::uuid, $3::uuid, $4, 'test', $5::uuid, $6::uuid)`,
          [tx.tenantId, identityId, a.test.id, unique('late'), y.leadId, a.lead.typeId],
        );
        await tx.query(
          `update tenant.inbox_lead_state set unread_count = 2
            where tenant_id = $1::uuid and lead_id = $2::uuid`,
          [tx.tenantId, y.leadId],
        );
      });
    });
    await runJob(a, suggestion.id);
    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7, 2, 3, 4, 5, 6, 7, 8]);
    expect(await pointingAt(a, y.leadId)).toEqual({ identities: 0, keys: 0, assessments: 0 });
    expect(await pointingAt(a, x.leadId)).toMatchObject({ identities: 3 });
    expect(await unreadOf(a, x.leadId)).toBe(5);
    expect((await leadRecord(a, x.leadId)).version).toBeGreaterThan(1);
  });
});

describe.concurrent('the assessments', () => {
  const assess = (t: InboxTenant, leadId: string, row: Record<string, unknown>) =>
    inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_lead_assessments
           (tenant_id, lead_id, type_id, assessed_seq, writing_seq, command_id, pending_values,
            pending_base_version, written_values, written_version)
         values ($1::uuid, $2::uuid, $3::uuid, 1, $4, $5::uuid, $6::jsonb, $7, $8::jsonb, 1)`,
        [
          tx.tenantId,
          leadId,
          t.bindings.lead.typeId,
          row.writing ?? null,
          row.commandId ?? null,
          row.pending ? JSON.stringify(row.pending) : null,
          row.base ?? null,
          JSON.stringify(row.written ?? {}),
        ],
      ),
    );
  const assessmentOf = async (t: InboxTenant, leadId: string) =>
    (
      await rows<Record<string, unknown>>(
        t,
        `select assessed_seq, writing_seq, pending_values, written_values
           from tenant.inbox_lead_assessments where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [leadId],
      )
    )[0];

  it("waits for the merged lead's open write, which is finished on its own record; nothing an assessment wrote moves", async () => {
    const person = await split(a);
    const { x, y, suggestion } = person;
    const f = a.lead.fields;
    await setLead(a, y.leadId, {
      [f.score]: 40,
      [f.service as string]: 'Roofing',
      [f.address as string]: 'Elm Street 1',
    });
    const { version } = await leadRecord(a, y.leadId);
    const commandId = newId();
    const pending = { [f.score]: 70 };
    const written = { [f.score]: 40, [f.service as string]: 'Roofing' };
    await assess(a, y.leadId, { writing: 2, commandId, pending, base: version, written });
    await assess(a, x.leadId, { written: { [f.qualified]: false } });
    const own = await assessmentOf(a, x.leadId);

    await runJob(a, suggestion.id);
    const again = { again: { afterSeconds: expect.any(Number) } };
    expect(await runJob(a, suggestion.id)).toEqual(again);
    expect(await runJob(a, suggestion.id)).toEqual(again);
    expect(await suggestionOf(a, x.leadId, y.leadId)).toMatchObject({ state: 'merging' });
    expect(await assessmentOf(a, y.leadId)).toMatchObject({ writing_seq: 2 });

    // The assessment's own job finishes it (TINB4S07a).
    const { store } = await recordsIn(a);
    await store.update(a.lead.typeId, y.leadId, {
      expectedVersion: version,
      values: pending,
      commandId,
    });
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_lead_assessments
            set assessed_seq = 2, writing_seq = null, command_id = null, pending_values = null,
                pending_base_version = null, written_values = written_values || $3::jsonb
          where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [tx.tenantId, y.leadId, JSON.stringify(pending)],
      ),
    );
    expect(await runJob(a, suggestion.id)).toBeUndefined();
    await expectMerged(a, person);
    expect((await leadRecord(a, y.leadId)).values[f.score]).toBe(70);
    expect(await assessmentOf(a, x.leadId)).toEqual(own);
    // The kept lead is assessed again; what a member wrote on the merged one came along.
    const kept = (await leadRecord(a, x.leadId)).values;
    expect([kept[f.score], kept[f.service as string]]).toEqual([undefined, undefined]);
    expect(kept[f.address as string]).toBe('Elm Street 1');
  });

  it('a write that ends after the merge read the lead is still known as one of an assessment', async () => {
    const person = await split(a);
    const { x, y, suggestion } = person;
    const score = a.lead.fields.score;
    const { version } = await leadRecord(a, y.leadId);
    const commandId = newId();
    const pending = { [score]: 70 };
    await assess(a, y.leadId, { writing: 2, commandId, pending, base: version });
    await runJob(a, suggestion.id);

    // Holds the suggestion's row, so step 4 waits between its read of the lead and its change.
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let holding: Promise<unknown> = Promise.resolve();
    let pid = 0;
    onStep.set(suggestion.id, async (step) => {
      if (step !== 3) return;
      await new Promise<void>((held, failed) => {
        holding = inChange(a.db, async (tx) => {
          const [me] = await tx.query<{ pid: number }>(
            `select pg_backend_pid() as pid from tenant.inbox_merge_suggestions
              where tenant_id = $1::uuid and id = $2::uuid for update`,
            [tx.tenantId, suggestion.id],
          );
          pid = me?.pid ?? 0;
          held();
          await released;
        });
        holding.catch(failed);
      });
    });
    const merging = runJob(a, suggestion.id);
    await expect
      .poll(
        async () =>
          (
            await rows<{ waits: boolean }>(
              a,
              `select $1::uuid is not null and exists (
                 select 1 from pg_stat_activity w where $2::int = any(pg_blocking_pids(w.pid))
               ) as waits`,
              [pid],
            )
          )[0]?.waits,
        { timeout: 10_000, interval: 20 },
      )
      .toBe(true);
    const { store } = await recordsIn(a);
    const done = await store.update(a.lead.typeId, y.leadId, {
      expectedVersion: version,
      values: pending,
      commandId,
    });
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_lead_assessments
            set assessed_seq = 2, writing_seq = null, command_id = null, pending_values = null,
                pending_base_version = null, written_values = $3::jsonb, written_version = $4
          where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [tx.tenantId, y.leadId, JSON.stringify(pending), done.version],
      ),
    );
    release();
    await holding;
    expect(await merging).toBeUndefined();
    await expectMerged(a, person);
    expect((await leadRecord(a, y.leadId)).values[score]).toBe(70);
    expect((await leadRecord(a, x.leadId)).values[score]).toBeUndefined();
  });
});

// ---------- who decides ----------

describe.concurrent('the lead binding', () => {
  it('without one the suggestion stays open, also after a member decided, and `bindLeads` queues it', async () => {
    const bare = await inboxTenant('inmergeb');
    made.push(bare.tenantId);
    const t = {
      ...bare,
      lead: a.lead,
      test: await addChannel(bare, 'test'),
      widget: await addChannel(bare, 'widget'),
    };
    const { x, y, suggestion } = await split(t);
    await runJob(t, suggestion.id);
    expect(await suggestionOf(t, x.leadId, y.leadId)).toMatchObject({ state: 'open' });

    await start(t, { keepId: x.leadId, mergeId: y.leadId, decidedBy: newId() });
    expect(await confirmationsOf(t, suggestion.id)).toHaveLength(2);
    expect(await mergeLeads(t.db, system, x.leadId, y.leadId)).toEqual({
      state: 'open',
      code: 'inbox_leads_not_bound',
    });
    const open = { state: 'open', keep_lead_id: null, decided_by: null, merge_cursor: {} };
    expect(await suggestionOf(t, x.leadId, y.leadId)).toMatchObject(open);
    expect(await confirmationsOf(t, suggestion.id)).toEqual([]);

    // A pair a member refused is not queued.
    const refused = await split(t);
    await dismiss(t, refused.suggestion.id);
    const waiting = await split(t);
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_merge_suggestions
           (tenant_id, id, type_id, lead_id, other_lead_id, reason, state, decided_by)
         values ($1::uuid, $2::uuid, $3::uuid, least($4::uuid, $5::uuid),
                 greatest($4::uuid, $5::uuid), 'member', 'dismissed', $6::uuid)`,
        [tx.tenantId, newId(), t.bindings.lead.typeId, waiting.x.leadId, waiting.y.leadId, newId()],
      ),
    );
    const ids = [suggestion.id, refused.suggestion.id, waiting.suggestion.id];
    const queued = () => Promise.all(ids.map((id) => eventsOf(t, id)));
    const before = await queued();
    await bindLeads(t.db, system, t.schema, leadMap);
    const after = await queued();
    expect(after.map((n, i) => n - (before[i] ?? 0))).toEqual([1, 0, 0]);
    await mergeByJob(t, suggestion.id);
    expect(await suggestionOf(t, x.leadId, y.leadId)).toMatchObject({ state: 'merged' });
  });
});

/** A member refuses a suggestion. */
const dismiss = (t: InboxTenant, suggestionId: string, by: string | null = newId()) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_merge_suggestions
          set state = 'dismissed', decided_by = $3::uuid, decided_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, suggestionId, by],
    ),
  );
/** What `x` wrote names the number of `y`: a suggestion of the reason `conversation_key`. */
const mention = (t: InboxTenant, x: Written, phone: string) =>
  inChange(t.db, (tx) =>
    recordConversationKeys(tx, {
      leadId: x.leadId,
      identityId: x.identityId,
      keys: [{ kind: 'phone', value: phone }],
    }),
  );
/** Moves a suggestion's times back, as if nobody had touched it for `seconds`. */
const age = (t: InboxTenant, suggestionId: string, seconds: number, created = seconds) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_merge_suggestions
          set updated_at = now() - make_interval(secs => $3),
              created_at = now() - make_interval(secs => $4)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, suggestionId, seconds, created],
    ),
  );

describe.concurrent('a pair a member dismissed', () => {
  it('is not merged by itself for a key both channels verify later: the row stays open, and the sweeper does not queue it', async () => {
    const [email, phone] = [address(), number()];
    const x = await seeded(a, { email, name: 'X' });
    const y = await seeded(a, { phone, name: 'Y' });
    await mention(a, x, phone);
    await dismiss(a, (await suggestionOf(a, x.leadId, y.leadId, 'conversation_key')).id);
    await prove(a, x, [{ kind: 'phone', value: phone }]);
    const later = await suggestionOf(a, x.leadId, y.leadId, 'shared_channel_key');
    await mergeByJob(a, later.id);
    await age(a, later.id, 3_600);
    const before = await eventsOf(a, later.id);
    await sweepInbox(contextOf(a));
    expect(await eventsOf(a, later.id)).toBe(before);
    expect(await suggestionOf(a, x.leadId, y.leadId, 'shared_channel_key')).toMatchObject({
      state: 'open',
    });
    expect(await refusal(start(a, automatic(later, x, y)))).toBe('inbox_leads_member');

    // A member can still merge it.
    await memberMerge(a, { suggestionId: later.id, keepId: x.leadId, mergeId: y.leadId });
    expect(await pointingAt(a, y.leadId)).toMatchObject({ identities: 0 });
  });

  it('a row the merge itself dismissed does not count', async () => {
    const { x, y, phone, suggestion } = await split(a);
    await mention(a, x, phone);
    const [member] = await inChange(a.db, (tx) =>
      tx.query<{ id: string }>(
        `insert into tenant.inbox_merge_suggestions
           (tenant_id, id, type_id, lead_id, other_lead_id, reason, state)
         values ($1::uuid, $2::uuid, $3::uuid, least($4::uuid, $5::uuid),
                 greatest($4::uuid, $5::uuid), 'member', 'dismissed') returning id`,
        [tx.tenantId, newId(), a.lead.typeId, x.leadId, y.leadId],
      ),
    );
    expect(member).toBeDefined();
    await mergeByJob(a, suggestion.id);
    expect(await pointingAt(a, y.leadId)).toMatchObject({ identities: 0 });
  });

  it.each([false, true])(
    'goes with the merged lead: the kept one is not merged with it by itself (it has a row of its own: %s)',
    async (repeated) => {
      const { x, y, email, phone, suggestion } = await split(a);
      const zEmail = address();
      const z = await seeded(a, { email: zEmail, name: 'Z' });
      // A member said that y and z are two people.
      await prove(a, y, [{ kind: 'email', value: zEmail }]);
      const refused = await suggestionOf(a, y.leadId, z.leadId, 'shared_channel_key');
      await dismiss(a, refused.id);
      // The pair of x and z has a row of the same reason already.
      if (repeated) await prove(a, x, [{ kind: 'email', value: zEmail }]);
      await mergeByJob(a, suggestion.id);
      const pair = await suggestionOf(a, x.leadId, z.leadId, 'shared_channel_key');
      expect(pair.state).toBe('dismissed');
      expect(pair.decided_by).not.toBeNull();
      expect(pair.id === refused.id).toBe(!repeated);
      if (repeated) {
        const [old] = (await suggestionsOf(a, y.leadId)).filter((s) => s.id === refused.id);
        expect(old).toMatchObject({ state: 'dismissed' });
      }
      const again = await write(a, { from: x.from, email, phone });
      expect(again.leadId).toBe(x.leadId);
      await mergeByJob(a, pair.id);
      expect(await pointingAt(a, z.leadId)).toMatchObject({ identities: 1 });
    },
  );
});

const automatic = (s: Suggestion, keep: Written, merge: Written): StartMerge => ({
  suggestionId: s.id,
  keepId: keep.leadId,
  mergeId: merge.leadId,
  decidedBy: null,
});

describe.concurrent('startMerge', () => {
  it('refuses one lead, another pair, the other lead kept, a merged lead, and a lead another merge moves; a repeat writes nothing', async () => {
    const { x, y, phone, suggestion } = await split(a);
    const z = await seeded(a, { email: address(), name: 'Z' });
    const by = newId();
    const input = { keepId: x.leadId, mergeId: y.leadId, decidedBy: by };
    expect(await refusal(start(a, { ...input, mergeId: x.leadId }))).toBe('inbox_leads_same');
    const other = { ...input, mergeId: z.leadId, suggestionId: suggestion.id };
    expect(await refusal(start(a, other))).toBe('inbox_leads_keep');
    const withoutMember = { keepId: x.leadId, mergeId: z.leadId, decidedBy: null };
    expect(await refusal(start(a, withoutMember))).toBe('inbox_leads_member');
    expect(await suggestionsOf(a, z.leadId)).toEqual([]);

    expect(await start(a, input)).toEqual({ suggestionId: suggestion.id, started: true });
    const queued = await eventsOf(a, suggestion.id);
    expect(await start(a, { ...input, decidedBy: newId() })).toEqual({
      suggestionId: suggestion.id,
      started: false,
    });
    expect(await eventsOf(a, suggestion.id)).toBe(queued);
    expect((await suggestionOf(a, x.leadId, y.leadId)).decided_by).toBe(by);
    const turned = { keepId: y.leadId, mergeId: x.leadId, decidedBy: by };
    expect(await refusal(start(a, turned))).toBe('inbox_leads_keep');
    const third = { keepId: z.leadId, mergeId: y.leadId, decidedBy: by };
    expect(await refusal(start(a, third))).toBe('inbox_leads_merging');

    expect(await mergeLeads(a.db, system, x.leadId, y.leadId)).toEqual({ state: 'merged' });
    expect(await refusal(start(a, third))).toBe('inbox_leads_merged');
    expect(await refusal(start(a, input))).toBe('inbox_leads_merged');
    // The kept lead can take more, and one without a suggestion gets the reason `member`.
    const more = await memberMerge(a, {
      keepId: z.leadId,
      mergeId: x.leadId,
      strangersConfirmed: true,
    });
    const [row] = (await suggestionsOf(a, z.leadId)).filter((s) => s.id === more);
    expect(row).toMatchObject({ reason: 'member', state: 'merged', keep_lead_id: z.leadId });
    // The history of the first merge names the lead everything is on now.
    const [first] = (await suggestionsOf(a, y.leadId)).filter((s) => s.id === suggestion.id);
    expect(first).toMatchObject({ state: 'merged', keep_lead_id: z.leadId });
    expect(await refusal(start(a, { ...input, keepId: z.leadId }))).toBe('inbox_leads_merged');
    const late = await write(a, { from: y.from, phone, text: 'after both' });
    expect(late.leadId).toBe(z.leadId);
  });

  it('a won lead is merged by a member only; an empty status is that of a new lead', async () => {
    const won = await split(a);
    await setStatus(a, won.y.leadId, 'won');
    await runJob(a, won.suggestion.id);
    expect(await suggestionOf(a, won.x.leadId, won.y.leadId)).toMatchObject({ state: 'open' });
    // Won between the start and the checks.
    await setStatus(a, won.y.leadId, 'new');
    await runJob(a, won.suggestion.id);
    await setStatus(a, won.y.leadId, 'won');
    expect(await mergeLeads(a.db, system, won.x.leadId, won.y.leadId)).toEqual({
      state: 'open',
      code: 'inbox_leads_closed',
    });
    expect(await suggestionOf(a, won.x.leadId, won.y.leadId)).toMatchObject({ state: 'open' });
    await memberMerge(a, { keepId: won.x.leadId, mergeId: won.y.leadId });

    const old = await split(a);
    // Written before the field existed: the store no longer lets a required value go.
    await withoutStatus(a, [old.x.leadId, old.y.leadId]);
    expect((await leadRecord(a, old.y.leadId)).values[a.lead.statusFieldId]).toBeUndefined();
    await mergeByJob(a, old.suggestion.id);
    expect(await pointingAt(a, old.y.leadId)).toMatchObject({ identities: 0 });
    expect((await leadRecord(a, old.y.leadId)).values[a.lead.statusFieldId]).toBe('merged');
  });

  it('a lead whose record a member deleted ends the suggestion; ids of another tenant name nothing and change nothing there', async () => {
    const { x, y, suggestion } = await split(a);
    const { store, bindings } = await recordsIn(a);
    const conversation = await conversationLead(a, y.conversationId);
    await store.update(bindings.inbox_conversation.typeId, y.conversationId, {
      expectedVersion: (conversation.row as RecordRow).version,
      values: { [bindings.inbox_conversation.fields.lead]: x.leadId },
    });
    const { version } = await leadRecord(a, y.leadId);
    await store.remove(bindings.lead.typeId, y.leadId, { expectedVersion: version });
    await mergeByJob(a, suggestion.id);
    expect(await suggestionOf(a, x.leadId, y.leadId)).toMatchObject({
      state: 'dismissed',
      decided_by: null,
    });

    const foreign = await split(b);
    expect(await mergeLeads(a.db, system, foreign.x.leadId, foreign.y.leadId)).toEqual({
      state: 'none',
    });
    await runJob(a, foreign.suggestion.id);
    const stolen = { keepId: x.leadId, mergeId: foreign.y.leadId, decidedBy: newId() };
    const { suggestionId } = await start(a, stolen);
    expect(await mergeLeads(a.db, system, x.leadId, foreign.y.leadId)).toEqual({
      state: 'dismissed',
      code: 'inbox_leads_gone',
    });
    expect(await confirmationsOf(a, suggestionId)).toEqual([]);
    expect(await pointingAt(b, foreign.y.leadId)).toMatchObject({ identities: 1 });
    expect((await suggestionsOf(b, foreign.y.leadId)).map((s) => s.state)).toEqual(['open']);
  });
});

/** Runs `sql` as the owner of the tables, for each table that may hold the tenant's records. */
const onRecords = (t: InboxTenant, sql: (table: string) => string, params: unknown[]) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    for (const table of ['tenant.records', 'tenant.records_v2']) {
      await c.query(sql(table), [t.tenantId, ...params]);
    }
    await c.query('commit');
  });
/** The leads as rows of before the status field: no value of it. */
const withoutStatus = (t: MergeTenant, ids: string[]) =>
  onRecords(
    t,
    (table) =>
      `update ${table} set data = data - $3::text
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [ids, t.lead.statusFieldId],
  );

describe.concurrent('the kept lead deleted half-way', () => {
  it('ends the merge: the other lead is not hidden for a lead that is gone', async () => {
    const { x, y, suggestion } = await split(a);
    await runJob(a, suggestion.id);
    onStep.set(suggestion.id, async (step) => {
      if (step !== 5) return;
      await onRecords(
        a,
        (table) =>
          `update ${table} set deleted_at = now() where tenant_id = $1::uuid and id = $2::uuid`,
        [x.leadId],
      );
    });
    expect(await mergeLeads(a.db, system, x.leadId, y.leadId)).toEqual({
      state: 'dismissed',
      code: 'inbox_leads_gone',
    });
    expect((await leadRecord(a, y.leadId)).values[a.lead.statusFieldId]).toBe('new');
  });
});

describe.concurrent('the sweeper', () => {
  it('resumes a merge nobody worked on for 5 minutes and queues an open one that was never asked; one that cannot merge waits longer each time', async () => {
    const stale = await split(b);
    await runJob(b, stale.suggestion.id);
    onStep.set(stale.suggestion.id, (step) => {
      if (step === 3) throw new Crash();
    });
    await expect(runJob(b, stale.suggestion.id)).rejects.toThrow(Crash);
    onStep.delete(stale.suggestion.id);
    const lost = await split(b);
    const won = await split(b);
    await setStatus(b, won.x.leadId, 'won');
    const all = [stale, lost, won].map((p) => p.suggestion.id);
    const counts = () => Promise.all(all.map((id) => eventsOf(b, id)));
    const none = await counts();
    await sweepInbox(contextOf(b));
    expect(await counts()).toEqual(none);

    for (const id of all) await age(b, id, 301);
    await sweepInbox(contextOf(b));
    const once = none.map((n) => n + 1);
    expect(await counts()).toEqual(once);
    await sweepInbox(contextOf(b));
    expect(await counts()).toEqual(once);
    for (const id of all) await mergeByJob(b, id);
    await expectMerged(b, stale);
    await expectMerged(b, lost);
    expect(await suggestionOf(b, won.x.leadId, won.y.leadId)).toMatchObject({ state: 'open' });

    // Asked an hour after it was written, half an hour ago: not yet; after an hour: again.
    const last = won.suggestion.id;
    const asked = await eventsOf(b, last);
    await age(b, last, 1_800, 5_400);
    await sweepInbox(contextOf(b));
    expect(await eventsOf(b, last)).toBe(asked);
    await age(b, last, 3_700, 7_300);
    await sweepInbox(contextOf(b));
    expect(await eventsOf(b, last)).toBe(asked + 1);
  });
});

// ---------- what a member's merge joins ----------

/** The conversations of the scope of one, and those the reply turn is told of. */
async function scopeOf(t: MergeTenant, conversationId: string, leadId: string) {
  const scope = await leadScope(t.db, conversationId, leadId);
  const context = await readContext(t.db, await recordsIn(t), {
    conversationId,
    channelKind: 'test',
    unanswered: 1,
    settings: settingsWith(),
  });
  return { ids: [...(scope?.conversationIds ?? [])].sort(), told: JSON.stringify(context) };
}
/** Each of `groups` (messages with their text) is one scope, in every direction, and no more. */
async function expectScopes(t: MergeTenant, leadId: string, groups: [Written, string][][]) {
  const all = groups.flat().map(([, text]) => text);
  for (const group of groups) {
    const ids = [...new Set(group.map(([w]) => w.conversationId))].sort();
    const texts = group.map(([, text]) => text);
    for (const [w, text] of group) {
      const scope = await scopeOf(t, w.conversationId, leadId);
      expect(scope.ids, text).toEqual(ids);
      expect(
        all.filter((other) => scope.told.includes(other)),
        text,
      ).toEqual(all.filter((other) => texts.includes(other)));
    }
  }
}

describe.concurrent("the scope after a member's merge", () => {
  it('two people of different proven keys are one, in both directions; visitors beside them stay apart', async () => {
    const [xEmail, yPhone] = [address(), number()];
    const x = await seeded(a, { email: xEmail, name: 'X', text: 'FACT-X' });
    const y = await seeded(a, { phone: yPhone, name: 'Y', text: 'FACT-Y' });
    const besideX = await visit(a, { email: xEmail, text: 'VISITOR-X' });
    const besideY = await visit(a, { phone: yPhone, text: 'VISITOR-Y' });
    expect([besideX.leadId, besideY.leadId]).toEqual([x.leadId, y.leadId]);
    const id = await memberMerge(a, {
      keepId: x.leadId,
      mergeId: y.leadId,
      strangersConfirmed: true,
    });
    expect(await confirmationsOf(a, id)).toEqual(
      [x, y]
        .map((w) => ({ identity_id: w.identityId, from_lead_id: w.leadId }))
        .sort((p, q) => (p.identity_id < q.identity_id ? -1 : 1)),
    );
    await expectScopes(a, x.leadId, [
      [
        [x, 'FACT-X'],
        [y, 'FACT-Y'],
      ],
      [[besideX, 'VISITOR-X']],
      [[besideY, 'VISITOR-Y']],
    ]);
    // The members see all of it.
    const { store, bindings } = await recordsIn(a);
    const timeline = await leadTimeline(a.db, store, bindings, { leadId: x.leadId });
    expect(timeline.items).toHaveLength(4);
  });

  it('a person and the visitor alone on a lead who typed their number before are one, in both directions, contact and all', async () => {
    const phone = number();
    const email = address();
    const visitor = await visit(a, { phone, email, text: 'FACT-VISITOR' });
    const person = await write(a, { phone, text: 'FACT-PERSON' });
    const suggestion = await suggestionOf(a, visitor.leadId, person.leadId);
    expect(suggestion.reason).toBe('unverified_channel_key');
    // Not between strangers: nobody is proven on the visitor's lead.
    const strangers = await a.db.read((tx) => betweenStrangers(tx, [suggestion.id]));
    expect(strangers.size).toBe(0);
    const { suggestionId } = await start(a, {
      suggestionId: suggestion.id,
      keepId: person.leadId,
      mergeId: visitor.leadId,
      decidedBy: newId(),
    });
    expect(await confirmationsOf(a, suggestionId)).toHaveLength(2);
    await runJob(a, suggestionId);
    await expectScopes(a, person.leadId, [
      [
        [visitor, 'FACT-VISITOR'],
        [person, 'FACT-PERSON'],
      ],
    ]);
    expect(await contactOf(a, person.leadId)).toEqual({ email, phone });
  });

  it('two visitors on one lead are nobody there: they stay apart from the person and from each other', async () => {
    const phone = number();
    const one = await visit(a, { phone, text: 'VISITOR-1' });
    const two = await visit(a, { phone, text: 'VISITOR-2' });
    expect(two.leadId).toBe(one.leadId);
    const person = await write(a, { phone, text: 'FACT-P' });
    const id = await memberMerge(a, { keepId: person.leadId, mergeId: one.leadId });
    expect((await confirmationsOf(a, id)).map((c) => c.identity_id)).toEqual([person.identityId]);
    await expectScopes(a, person.leadId, [
      [[one, 'VISITOR-1']],
      [[two, 'VISITOR-2']],
      [[person, 'FACT-P']],
    ]);
  });

  it('what is confirmed is transitive, and only among the identities of one lead', async () => {
    const people = [];
    for (const text of ['FACT-1', 'FACT-2', 'FACT-3']) {
      people.push([await seeded(a, { email: address(), name: text, text }), text] as [
        Written,
        string,
      ]);
    }
    const [one, two, three] = people.map(([w]) => w) as [Written, Written, Written];
    const yes = { strangersConfirmed: true };
    await memberMerge(a, { keepId: one.leadId, mergeId: two.leadId, ...yes });
    await memberMerge(a, { keepId: three.leadId, mergeId: one.leadId, ...yes });
    await expectScopes(a, three.leadId, [people]);
    // One of them is on another lead later (a member deleted theirs): out of the scope.
    const other = await seeded(a, { email: address(), name: 'Other' });
    await inChange(a.db, (tx) =>
      tx.query(
        `update tenant.inbox_identities set lead_id = $3::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, two.identityId, other.leadId],
      ),
    );
    const scope = await leadScope(a.db, one.conversationId, three.leadId);
    expect(scope?.conversationIds).not.toContain(two.conversationId);
  });

  it('a new decision replaces what a restore left of an old one', async () => {
    const { x, y, suggestion } = await split(a);
    const left = newId();
    await inChange(a.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_identity_confirmations
           (tenant_id, suggestion_id, identity_id, from_lead_id, confirmed_by)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid)`,
        [tx.tenantId, suggestion.id, left, y.leadId, newId()],
      ),
    );
    await runJob(a, suggestion.id);
    expect(await confirmationsOf(a, suggestion.id)).toEqual([]);
    expect(await mergeLeads(a.db, system, x.leadId, y.leadId)).toEqual({ state: 'merged' });
  });
});

describe.concurrent('two proven people only a visitor links', () => {
  const linked = async (order: 'person first' | 'visitor first') => {
    const [email, phone] = [address(), number()];
    const p = await write(a, { email });
    const bridge = { email, phone, text: 'BRIDGE' };
    if (order === 'visitor first') await visit(a, bridge);
    const q = await write(a, { phone });
    if (order === 'person first') await visit(a, bridge);
    return { p, q };
  };
  it.each(['person first', 'visitor first'] as const)(
    'are refused without the confirmation, and nothing changes (%s)',
    async (order) => {
      const { p, q } = await linked(order);
      const suggestion = await suggestionOf(a, p.leadId, q.leadId);
      expect(suggestion.reason).toBe('unverified_channel_key');
      const strangers = await a.db.read((tx) => betweenStrangers(tx, [suggestion.id]));
      expect([...strangers]).toEqual([suggestion.id]);
      for (const [keep, merge] of [
        [p, q],
        [q, p],
      ] as const) {
        const input = { keepId: keep.leadId, mergeId: merge.leadId, decidedBy: newId() };
        const same = { ...input, suggestionId: suggestion.id, strangersConfirmed: false };
        expect(await refusal(start(a, input))).toBe('inbox_leads_strangers');
        expect(await refusal(start(a, same))).toBe('inbox_leads_strangers');
      }
      expect(await suggestionOf(a, p.leadId, q.leadId)).toEqual(suggestion);
      expect(await confirmationsOf(a, suggestion.id)).toEqual([]);
      expect(await eventsOf(a, suggestion.id)).toBe(0);
      await memberMerge(a, { keepId: p.leadId, mergeId: q.leadId, strangersConfirmed: true });
    },
  );

  it('are no strangers once a channel proved one key on both sides', async () => {
    const [email, phone] = [address(), number()];
    const p = await seeded(a, { email, name: 'P' });
    const q = await seeded(a, { phone, name: 'Q' });
    await mention(a, p, phone);
    const said = await suggestionOf(a, p.leadId, q.leadId);
    const strangers = () => a.db.read((tx) => betweenStrangers(tx, [said.id]));
    expect((await strangers()).size).toBe(1);
    await prove(a, p, [{ kind: 'phone', value: phone }]);
    expect((await strangers()).size).toBe(0);
  });
});

describe.concurrent('two proven people nothing proven links (F3 and F5 of the review before the merge)', () => {
  /** Two people of the test channel who share no key, with a suggestion that says they do. */
  const apart = async () => {
    const x = await seeded(a, { email: address(), name: 'X' });
    const y = await seeded(a, { email: address(), name: 'Y' });
    const pair = { leadId: x.leadId, otherLeadId: y.leadId };
    const id = await inChange(a.db, (tx) =>
      suggestMerge(tx, { ...pair, reason: 'shared_channel_key', keyKind: 'email' }),
    );
    return { x, y, id: id as string };
  };

  it('an automatic merge needs a key verified on both sides now, not only none that is not', async () => {
    const { x, y, id } = await apart();
    const alone = { suggestionId: id, keepId: x.leadId, mergeId: y.leadId, decidedBy: null };
    expect(await refusal(start(a, alone))).toBe('inbox_leads_member');
    await mergeByJob(a, id);
    // It waits for a member, who is told that they may be strangers.
    expect(await suggestionOf(a, x.leadId, y.leadId)).toMatchObject({
      state: 'open',
      reason: 'unverified_channel_key',
    });
    expect((await leadRecord(a, y.leadId)).values[a.lead.statusFieldId]).toBe('new');
  });

  it('they are strangers whatever a suggestion says, and without one too', async () => {
    const { x, y, id } = await apart();
    const z = await seeded(a, { phone: number(), name: 'Z' });
    for (const other of [y, z]) {
      const input = { keepId: x.leadId, mergeId: other.leadId, decidedBy: newId() };
      expect(await refusal(start(a, input))).toBe('inbox_leads_strangers');
    }
    expect((await suggestionsOf(a, x.leadId)).map((s) => [s.id, s.state])).toEqual([[id, 'open']]);
    // A key both channels proved says that they are one.
    const email = address();
    for (const who of [x, z]) await prove(a, who, [{ kind: 'email', value: email }]);
    await start(a, { keepId: x.leadId, mergeId: z.leadId, decidedBy: newId() });
  });
});

describe.concurrent('the contact of the kept lead', () => {
  it("a visitor's typed address fills nothing of a proven person's lead", async () => {
    const [typed, phone] = [address(), number()];
    // Two visitors typed it: neither is the lead's person.
    const one = await visit(a, { phone, email: typed });
    await visit(a, { phone, email: typed });
    expect(await contactOf(a, one.leadId)).toEqual({ email: typed, phone });
    const person = await write(a, { phone, text: 'really me' });
    await memberMerge(a, { keepId: person.leadId, mergeId: one.leadId });
    expect(await contactOf(a, person.leadId)).toEqual({ email: undefined, phone });
  });

  it("a visitor's typed address does not stay when a proven person joins the kept lead", async () => {
    const [typed2, phone2] = [address(), number()];
    const kept = await visit(a, { phone: phone2, email: typed2 });
    await visit(a, { phone: phone2, email: typed2 });
    const owner = await write(a, { phone: phone2 });
    await memberMerge(a, { keepId: kept.leadId, mergeId: owner.leadId });
    expect(await contactOf(a, kept.leadId)).toEqual({ email: undefined, phone: phone2 });
  });

  it('a proven address takes the place of a typed one', async () => {
    const [typed3, proven3] = [address(), address()];
    const crowd = await visit(a, { email: typed3 });
    await visit(a, { email: typed3 });
    const known = await seeded(a, { email: proven3, name: 'Known' });
    await memberMerge(a, { keepId: crowd.leadId, mergeId: known.leadId });
    expect((await contactOf(a, crowd.leadId)).email).toBe(proven3);
  });

  it('a value a member wrote stays on the kept lead', async () => {
    const [typed4, phone4, byMember] = [address(), number(), address()];
    const visitors = await visit(a, { phone: phone4, email: typed4 });
    await visit(a, { phone: phone4, email: typed4 });
    await setLead(a, visitors.leadId, { [a.bindings.lead.fields.email]: byMember });
    const last = await write(a, { phone: phone4 });
    await memberMerge(a, { keepId: visitors.leadId, mergeId: last.leadId });
    expect((await contactOf(a, visitors.leadId)).email).toBe(byMember);
  });

  it('a value a member wrote on the merged lead fills the kept one, also when a visitor there typed the same', async () => {
    const [member5, phone5] = [address(), number()];
    const x = await seeded(a, { phone: phone5, name: 'X' });
    const y = await seeded(a, { phone: number(), name: 'Y' });
    await setLead(a, y.leadId, { [a.bindings.lead.fields.email]: member5 });
    await visit(a, { phone: phone5, email: member5 });
    const strangersConfirmed = true;
    await memberMerge(a, { keepId: x.leadId, mergeId: y.leadId, strangersConfirmed });
    expect((await contactOf(a, x.leadId)).email).toBe(member5);
  });

  it('empty fields, the channels and the latest message come from the merged lead; what is set stays', async () => {
    const f = a.lead.fields;
    const early = new Date(Date.now() - 60_000).toISOString();
    const x = await write(a, { email: address(), name: null, sentAt: early, text: 'older' });
    const y = await visit(a, { phone: number(), name: 'Yara', text: 'newer' });
    const budget = { amount: 120_000, currency: 'EUR' };
    await setLead(a, y.leadId, { [f.budget as string]: budget, [f.urgency as string]: 'high' });
    await setLead(a, x.leadId, { [f.urgency as string]: 'low' });
    const id = await memberMerge(a, { keepId: x.leadId, mergeId: y.leadId });
    const kept = await leadRecord(a, x.leadId);
    expect(kept.values).toMatchObject({
      [f.budget as string]: budget,
      [f.urgency as string]: 'low',
    });
    expect(fieldValue(a, 'lead', kept, 'name')).toBe('Yara');
    expect(fieldValue(a, 'lead', kept, 'channels')).toEqual(['widget', 'test']);
    expect(fieldValue(a, 'lead', kept, 'last_message_preview')).toBe('newer');
    expect(fieldValue(a, 'lead', kept, 'last_channel')).toBe('widget');
    expect(kept.values[f.mergedInto]).toBeUndefined();
    // Nothing of a person is in the audit rows and events of the merge.
    const said = JSON.stringify(
      await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        const said = await c.query(
          `select to_jsonb(l) as said from tenant.audit_log l
            where tenant_id = $1::uuid and object_id = $2
           union all
           select payload from tenant.outbox
            where tenant_id = $1::uuid and payload ->> 'suggestionId' = $2`,
          [a.tenantId, id],
        );
        await c.query('commit');
        return said;
      }),
    );
    expect(said).toContain(x.leadId);
    for (const value of ['Yara', 'newer', '@merge.test', '+1512'])
      expect(said).not.toContain(value);
  });
});

describe.concurrent('a field the member who decided may not write (F-TINB4-14)', () => {
  const budget = { amount: 120_000, currency: 'EUR' };
  /** Two leads whose merge began: the one that goes has a budget and a service. */
  const begun = async (fillable?: string[]) => {
    const x = await seeded(a, { email: address(), name: 'X' });
    const y = await seeded(a, { email: address(), name: 'Y' });
    const f = a.lead.fields as Record<string, string>;
    await setLead(a, y.leadId, { [f.budget as string]: budget, [f.service as string]: 'roof' });
    const { suggestionId } = await start(a, {
      keepId: x.leadId,
      mergeId: y.leadId,
      decidedBy: newId(),
      strangersConfirmed: true,
      ...(fillable ? { fillable } : {}),
    });
    const kept = async () => {
      const { values } = await leadRecord(a, x.leadId);
      return { budget: values[f.budget as string], service: values[f.service as string] };
    };
    return { x, y, suggestionId, kept };
  };

  it.each(['after step 4', "after the write of the kept lead's record"])(
    'is not filled by a run that goes on %s either, and is named',
    async (where) => {
      const { budget: locked, service } = a.lead.fields;
      const { x, suggestionId, kept } = await begun([service as string]);
      let cut = false;
      const crash = () => {
        if (cut) return;
        cut = true;
        throw new Crash();
      };
      if (where === 'after step 4') onStep.set(suggestionId, (at) => at === 4 && crash());
      else onWrite.set(x.leadId, (at) => at === 6 && crash());
      await expect(runJob(a, suggestionId)).rejects.toThrow(Crash);
      await runJob(a, suggestionId);
      expect(cut).toBe(true);
      expect(await kept()).toEqual({ budget: undefined, service: 'roof' });
      const steps = await rows<{ detail: { step?: number; notCarried?: string[] } }>(
        a,
        `select detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'inbox.leads.merge' and object_id = $2`,
        [suggestionId],
      );
      const step6 = steps.filter((row) => row.detail.step === 6);
      expect(step6.map((row) => row.detail.notCarried)).toEqual([[locked]]);
    },
  );

  it('is none when the cursor names no fields, as for server code: all are filled', async () => {
    const { x, y, suggestionId, kept } = await begun();
    expect((await suggestionOf(a, x.leadId, y.leadId)).merge_cursor).toEqual({});
    await runJob(a, suggestionId);
    expect(await kept()).toEqual({ budget, service: 'roof' });
  });
});

// ---------- the members ----------

describe.concurrent('a merged lead', () => {
  it('leaves the list, keeps an old lead without a status in it, and cannot be answered', async () => {
    const app = testApp();
    const ws = await crmWorkspace();
    made.push(ws.tenantId);
    await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test']);
    const call = (path: string, input?: unknown) =>
      answer<{ items: { row: { id: string } }[]; data?: { issues: unknown[] } }>(
        app.as(ws.members.admin.session, ws.host).call(path, input),
      );
    expect((await call('inbox.settings.bind')).status).toBe(200);
    const { bindings } = await inboxRecords(ws.tenantId);
    const base = { tenantId: ws.tenantId, db: ws.db, schema: a.schema, bindings };
    const t: MergeTenant = {
      ...base,
      lead: a.lead,
      test: await addChannel(base, 'test'),
      widget: await addChannel(base, 'widget'),
    };
    const { x, y } = await split(t);
    const old = await seeded(t, { email: address(), name: 'Old' });
    await withoutStatus(t, [old.leadId]);
    const listed = async (filter?: Record<string, unknown>) => {
      const res = await call('inbox.leads.list', filter ? { filter } : {});
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data.items.map((i) => i.row.id).sort();
    };
    const all = [x.leadId, y.leadId, old.leadId].sort();
    expect(await listed()).toEqual(all);
    t.lead = await bindLeads(ws.db, system, t.schema, leadMap);
    expect(await listed()).toEqual(all);
    await memberMerge(t, { keepId: x.leadId, mergeId: y.leadId });
    const left = [x.leadId, old.leadId].sort();
    expect(await listed()).toEqual(left);
    expect(await listed({ channel: 'test' })).toEqual(left);
    expect(await listed({ unreadOnly: true })).toEqual(left);

    const send = { leadId: y.leadId, text: 'Hello', commandId: newId() };
    const res = await call('inbox.messages.send', send);
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.data)).toContain('inbox_leads_merged');
    expect(JSON.stringify(res.data)).toContain(inboxText('error.inbox_leads_merged'));
    expect((await call('inbox.messages.send', { ...send, leadId: x.leadId })).status).toBe(200);

    // Who may not see the status gets the same list, not a refusal.
    const all4: TypePolicy = {
      read: { allow: true },
      create: { allow: false },
      update: { allow: false },
      delete: { allow: false },
      hidden: [],
      readonly: [],
    };
    const store = createRecordStore({
      db: t.db,
      schema: t.schema,
      policy: {
        types: { [t.lead.typeId]: { ...all4, hidden: [t.lead.statusFieldId] } },
        all: all4,
      },
      actor: system,
    });
    // The answer above read the kept lead.
    for (const [input, ids] of [
      [{}, left],
      [{ filter: { unreadOnly: true } }, [old.leadId]],
    ] as const) {
      const page = await listLeads(t.db, store, bindings, input);
      expect(page.items.map((i) => i.row.id).sort()).toEqual(ids);
      expect(page.items[0]?.row.values).not.toHaveProperty(t.lead.statusFieldId);
    }
    // Without conversations of its own there is nothing to answer there either.
    const reply = replyConversation(t.db, store, bindings, { leadId: y.leadId });
    expect(await refusal(reply)).toBe('inbox_no_channel');
  });
});

describe.concurrent('the registration', () => {
  it('a second call changes nothing', () => {
    expect(() => registerLeadJobs()).not.toThrow();
  });
});
