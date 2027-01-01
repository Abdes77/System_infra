// The job `inbox.leads.assess` (step TINB4S07b; docs/design/part-36.md D12, D15; QINB.68). The cases
// marked "ported" are adapted from the owner's Customer-Support repository,
// `packages/pipeline/src/composition/leads.db.test.ts` (https://github.com/Abdes77/customer-support,
// branch claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code): a scored
// lead for every conversation with a message, also when no fact was found, the same facts told again,
// and spam turned away. New: the events and the fold, what stops a run before the model, the daily
// and the monthly limit, a lead that is won, lost or merged, the keys, what the reply turn and a merge ask for, whose words count when a website visitor
// typed somebody's address, runs that fail, and the sweeper's rule for a write no run can finish.
// The model is a mock (`modelHooks.languageModel`); every message is stored by the real ingest.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type JobContext, jobByName, namedAccountOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { stayedSilent } from '../../../src/inbox/ai/reply/commit.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { registerInboxJobs } from '../../../src/inbox/jobs.ts';
import {
  bindLeads,
  type LeadAssessmentKey,
  type LeadBinding,
  type LeadMap,
} from '../../../src/inbox/leads/binding.ts';
import { PROMPT_VERSION } from '../../../src/inbox/leads/fields.ts';
import { ASSESS_EVERY_SECONDS, assessAsked, assessState } from '../../../src/inbox/leads/job.ts';
import { INBOX_LEADS_ASSESS_JOB, INBOX_LEADS_MERGE_JOB } from '../../../src/inbox/leads/match.ts';
import { mergeLeads, startMerge } from '../../../src/inbox/leads/merge.ts';
import { writeHooks } from '../../../src/inbox/leads/write.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { INBOX_SWEEP_JOB } from '../../../src/inbox/sweep.ts';
import { quotaUsageCache, setQuotaUsage } from '../../../src/limits/quota.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { defaultUsageWriter } from '../../../src/usage.ts';
import { callTools, say } from '../ai/conversations.ts';
import { TEST_BUSINESS } from '../ai/fixtures.ts';
import {
  addChannel,
  emailMessage,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  type MessageInput,
  rows,
  testMessage,
  unique,
} from '../support.ts';

const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const system = { userId: null, staffId: null, requestId: 'inbox-assess-test' };
const ASSESS_TOPIC = `job.${INBOX_LEADS_ASSESS_JOB}`;

interface Tenant extends InboxTenant {
  lead: LeadBinding;
  channels: Record<'test' | 'email' | 'widget', StageChannel>;
}
/** The tenant most cases share; each writes with people of its own. */
let t: Tenant;
/** The tenant whose feature, binding and status change, and whose events the real runner takes. */
let u: Tenant;

async function tenant(): Promise<Tenant> {
  const made = await inboxTenant('inassess');
  await grantFeatures(made.tenantId, ['inbox.ai.leads', 'inbox.ai.reply']);
  const lead = await bindLeads(made.db, system, made.schema, leadMap);
  const [test, email, widget] = [
    await addChannel(made, 'test'),
    await addChannel(made, 'email'),
    await addChannel(made, 'widget'),
  ];
  return { ...made, lead, channels: { test, email, widget } };
}

beforeAll(async () => {
  resetJobs();
  registerInboxJobs();
  [t, u] = (await Promise.all([tenant(), tenant()])) as [Tenant, Tenant];
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await inChange(t.db, async (tx) => {
    await tx.query('update tenant.inbox_settings set ai = $2::jsonb where tenant_id = $1::uuid', [
      tx.tenantId,
      JSON.stringify(ai),
    ]);
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
}, 60_000);

const defaultRuntime = inboxModelHooks.runtime;
beforeEach(() => {
  inboxModelHooks.writeUsage = async () => {};
  limitTo(undefined);
  // Past the reply job's debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
});
afterEach(() => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
  writeHooks.afterStep = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  inboxModelHooks.runtime = defaultRuntime;
  await closeJobsHarness();
  resetJobs();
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

// ---------- the model ----------

type Answer = ReturnType<typeof say>;
/** A model that gives `answers` in turn, the last one again and again; `during` runs in each call. */
function scripted(answers: Answer[], during?: () => Promise<unknown>) {
  let at = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      await during?.();
      return answers[Math.min(at++, answers.length - 1)] as Answer;
    },
  });
  modelHooks.languageModel = model;
  return {
    calls: () => model.doGenerateCalls.length,
    /** What the last call was sent, as text. */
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
const NOTHING = found();

/** A message with every fact the settings require, and what the model reads in it. */
const QUALIFYING = 'I need roof repair at 12 Main St, Austin 78701, as soon as possible.';
const QUALIFYING_FACTS = found(
  ['address', '12 Main St, Austin 78701'],
  ['service', 'roof repair'],
  ['urgency', 'high', 'as soon as possible'],
);

// ---------- messages and events ----------

interface Written {
  messageId: string;
  conversationId: string;
  identityId: string;
  leadId: string;
}
async function write(w: Tenant, channel: StageChannel, message: NormalizedInbound) {
  const { messageId } = await stageInbound(w.db, channel, message);
  await ingestStaged(jobContext(w, messageId));
  const [row] = await rows<{ conversation_id: string; identity_id: string; lead_id: string }>(
    w,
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
    messageId,
    conversationId: row.conversation_id,
    identityId: row.identity_id,
    leadId: row.lead_id,
  } satisfies Written;
}
const byTest = (input: MessageInput, w = t) => write(w, w.channels.test, testMessage(input));
const byEmail = (from: string, text: string) =>
  write(t, t.channels.email, emailMessage({ from, name: 'Vera Quill', thread: null, text }));
/** A website visitor: the name, email and phone are what they typed into the start form. */
const byWidget = (input: MessageInput) =>
  write(t, t.channels.widget, { ...testMessage(input), channel: 'widget' });

/** The context of a run for an event of `topic`, as the runner builds it. */
function contextOf(w: Tenant, topic: string, payload: Json, over: Partial<JobContext> = {}) {
  const eventId = newId();
  return {
    job: INBOX_LEADS_ASSESS_JOB,
    tenantId: w.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: w.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: { id: eventId, topic, payload, createdAt: new Date() },
    idempotencyKey: `${INBOX_LEADS_ASSESS_JOB}:${eventId}`,
    commit: (change) => commitChange(w.db, change),
    ...over,
  } satisfies JobContext as JobContext;
}
/** The event of a stored message. */
const storedOf = (m: Written, w = t, over: Partial<JobContext> = {}) =>
  contextOf(
    w,
    INBOX_MESSAGE_STORED,
    { conversationId: m.conversationId, messageId: m.messageId, direction: 'in' },
    over,
  );
const askedOf = (payload: Json, w = t) => contextOf(w, ASSESS_TOPIC, payload);
const waits = { again: { afterSeconds: expect.any(Number) } };

/** One turn of the reply job for a message; what it asks the assess job for. */
async function replyTo(m: Written, answers: Answer[]): Promise<Json[]> {
  scripted(answers);
  await runReply({ ...storedOf(m), job: INBOX_REPLY_JOB });
  return askedFor(m.leadId);
}
/** The payloads of the events that ask for an assessment of the lead. */
const askedFor = async (leadId: string, w = t) =>
  (
    await rows<{ payload: Json }>(
      w,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 and payload ->> 'leadId' = $3
        order by created_at, id`,
      [ASSESS_TOPIC, leadId],
    )
  ).map((r) => r.payload);

/** As if the last run of the lead began `seconds` earlier. */
const age = (leadId: string, seconds = ASSESS_EVERY_SECONDS, w = t) =>
  inChange(w.db, (tx) =>
    tx.query(
      `update tenant.inbox_lead_assessments
          set last_run_at = last_run_at - make_interval(secs => $3)
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, leadId, seconds],
    ),
  );

// ---------- what is read back ----------

const turnsOf = (conversationId: string, w = t) =>
  rows<Record<string, unknown>>(
    w,
    `select outcome, task, seq, tokens, model, prompt_version, guard_codes, message_id
       from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and conversation_id = $2::uuid and task = 'inbox.leads'
      order by created_at, id`,
    [conversationId],
  );
const outcomesOf = async (conversationId: string, w = t) =>
  (await turnsOf(conversationId, w)).map((r) => r.outcome);
async function rowOf(leadId: string, w = t) {
  const [row] = await rows<Record<string, unknown>>(
    w,
    'select * from tenant.inbox_lead_assessments where tenant_id = $1::uuid and lead_id = $2::uuid',
    [leadId],
  );
  return row;
}
const keysOf = (leadId: string) =>
  rows<{ kind: string; value: string; source: string; identity_id: string }>(
    t,
    `select kind, value, source, identity_id from tenant.inbox_identity_keys
      where tenant_id = $1::uuid and lead_id = $2::uuid order by kind, value, identity_id`,
    [leadId],
  );
async function recordOf(leadId: string, w = t) {
  const { store } = await inboxRecords(w.tenantId);
  const row = await store.get(w.lead.typeId, leadId);
  if (!row) throw new Error('the lead record is gone');
  return row;
}
/** The mapped values of the lead by their keys, and its version. */
async function leadOf(leadId: string, w = t) {
  const { values, version } = await recordOf(leadId, w);
  const keys = Object.keys(w.lead.fields) as LeadAssessmentKey[];
  const mapped = keys.map((key) => [key, values[w.lead.fields[key] as string]]);
  return {
    ...(Object.fromEntries(mapped) as Partial<Record<LeadAssessmentKey, unknown>>),
    status: values[w.lead.statusFieldId],
    version,
  };
}
/** Everything an assessment could change of a lead. */
const stateOf = async (leadId: string) => ({
  record: await recordOf(leadId),
  row: await rowOf(leadId),
  keys: await keysOf(leadId),
});

// ---------- the events and the fold ----------

describe('what starts an assessment', () => {
  it('three messages through the real runner lead to one model call, one turn and a scored lead; nothing the customer wrote is in the turn, the audit or the events', async () => {
    const from = unique('p');
    const texts = ['Hello, FACT-ONE.', `FACT-TWO: ${QUALIFYING}`, 'FACT-THREE, thank you.'];
    for (const text of texts)
      await stageInbound(u.db, u.channels.test, testMessage({ from, text }));
    const model = scripted([QUALIFYING_FACTS]);
    const ran = (await runJobsUntilIdle({ tenantIds: [u.tenantId] })).filter(
      (r) => r.job === INBOX_LEADS_ASSESS_JOB,
    );
    expect(ran.map((r) => r.outcome)).toEqual(['done', 'done', 'done']);
    expect(model.calls()).toBe(1);
    for (const word of ['FACT-ONE', 'FACT-TWO', 'FACT-THREE']) expect(model.sent()).toContain(word);

    const [lead] = await rows<{ lead_id: string; conversation_id: string }>(
      u,
      `select i.lead_id, th.conversation_id from tenant.inbox_identities i
         join tenant.inbox_threads th on th.tenant_id = i.tenant_id and th.identity_id = i.id
        where i.tenant_id = $1::uuid and i.external_id = $2`,
      [from],
    );
    const { lead_id: leadId, conversation_id: conversationId } = lead as typeof lead & object;
    expect(await leadOf(leadId, u)).toMatchObject({
      qualified: true,
      status: 'qualified',
      address: '12 Main St, Austin 78701',
      service: 'roof repair',
      urgency: 'high',
    });
    const turns = await turnsOf(conversationId, u);
    expect(turns).toEqual([
      {
        outcome: 'assessed',
        task: 'inbox.leads',
        seq: 3,
        tokens: expect.any(Number),
        model: expect.any(String),
        prompt_version: PROMPT_VERSION,
        guard_codes: [],
        message_id: null,
      },
    ]);
    expect(turns[0]?.tokens).toBeGreaterThan(0);
    expect(await rowOf(leadId, u)).toMatchObject({ requested_at: null, error_code: null });
    const told = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [u.tenantId]);
      const out = [
        await c.query('select * from tenant.inbox_ai_turns where tenant_id = $1::uuid', [
          u.tenantId,
        ]),
        await c.query(
          `select * from tenant.audit_log where tenant_id = $1::uuid and action like 'inbox.leads.%'`,
          [u.tenantId],
        ),
        await c.query(
          `select * from tenant.outbox where tenant_id = $1::uuid and topic like 'inbox.leads.%'`,
          [u.tenantId],
        ),
      ];
      await c.query('rollback');
      return out;
    });
    for (const list of told) expect(list.length).toBeGreaterThan(0);
    expect(JSON.stringify(told)).not.toMatch(/FACT-|Main St|roof repair/i);
  });

  it('is an inbound message of this tenant, looked up by its id; anything else in the event is not trusted', async () => {
    const [x, y] = [await byTest({ text: 'I am X.' }), await byTest({ text: 'I am Y.' })];
    const foreign = await byTest({ text: 'I am of another tenant.' }, u);
    const model = scripted([NOTHING]);
    const { messageId, conversationId } = x;
    for (const event of [
      { direction: 'out', messageId, conversationId },
      { messageId, conversationId },
      { direction: 'in', conversationId },
      { direction: 'in', messageId: foreign.messageId, conversationId },
      null,
    ]) {
      expect(await assessAsked(contextOf(t, INBOX_MESSAGE_STORED, event))).toBeUndefined();
    }
    for (const payload of [
      { leadId: foreign.leadId },
      { leadId: foreign.leadId, conversationId: foreign.conversationId },
      { leadId: x.leadId, conversationId: foreign.conversationId },
      { leadId: x.leadId, conversationId: y.conversationId, notAFit: 'spam' },
      { leadId: x.leadId, conversationId: 'none', notAFit: 'spam' },
      { leadId: newId() },
      { conversationId },
    ]) {
      expect(await assessAsked(askedOf(payload))).toBeUndefined();
    }
    expect(model.calls()).toBe(0);
    for (const { leadId } of [x, y]) expect(await rowOf(leadId)).toBeUndefined();

    // The message says whose it is, not the conversation the event names beside it.
    const lying = { direction: 'in', messageId, conversationId: y.conversationId };
    await assessAsked(contextOf(t, INBOX_MESSAGE_STORED, lying));
    expect(model.sent()).toContain('I am X.');
    expect(await rowOf(y.leadId)).toBeUndefined();
    // A category that is none is not kept.
    await assessAsked(askedOf({ leadId: y.leadId, notAFit: 'a stranger' }));
    expect(model.sent()).toContain('I am Y.');
    expect(await rowOf(y.leadId)).toMatchObject({ not_a_fit_code: null });
  });

  it('folds what comes within the minute into one later run, and loses none of it', async () => {
    const from = unique('p');
    const model = scripted([NOTHING]);
    const first = await byTest({ from, text: 'MESSAGE-1' });
    await assessAsked(storedOf(first));
    const { leadId } = first;
    const [second, third] = [
      storedOf(await byTest({ from, text: 'MESSAGE-2' })),
      storedOf(await byTest({ from, text: 'MESSAGE-3' })),
    ];
    for (const event of [second, third]) {
      const answer = await assessAsked(event);
      expect(answer).toEqual(waits);
      const seconds = (answer as { again: { afterSeconds: number } }).again.afterSeconds;
      expect(seconds).toBeGreaterThan(ASSESS_EVERY_SECONDS - 15);
      expect(seconds).toBeLessThanOrEqual(ASSESS_EVERY_SECONDS);
    }
    expect(model.calls()).toBe(1);
    expect((await rowOf(leadId))?.requested_at).not.toBeNull();
    await age(leadId);
    // The same events, a minute later: the first of them runs, the other is answered by that run.
    expect(await assessAsked(second)).toBeUndefined();
    expect(model.calls()).toBe(2);
    for (const n of [1, 2, 3]) expect(model.sent()).toContain(`MESSAGE-${n}`);
    expect(await assessAsked(third)).toBeUndefined();
    expect(model.calls()).toBe(2);
    expect(await outcomesOf(first.conversationId)).toEqual(['assessed', 'assessed']);
    expect((await rowOf(leadId))?.requested_at).toBeNull();
  });

  it('keeps a category that is given late, also by an event from before the last run', async () => {
    const m = await byTest({ text: 'Cheap SEO for you.' });
    const late = askedOf({ leadId: m.leadId, conversationId: m.conversationId, notAFit: 'spam' });
    await new Promise((done) => setTimeout(done, 5));
    const model = scripted([NOTHING]);
    await assessAsked(storedOf(m));
    expect(await assessAsked(late)).toEqual(waits);
    expect(await rowOf(m.leadId)).toMatchObject({ not_a_fit_code: 'spam' });
    expect((await leadOf(m.leadId)).status).toBe('new');
    await age(m.leadId);
    expect(await assessAsked(late)).toBeUndefined();
    expect(model.calls()).toBe(2);
    expect((await leadOf(m.leadId)).status).toBe('not_a_fit');
  });
});

// ---------- what stops a run ----------

describe('a run that may not ask the model', () => {
  /** No model call, no assessment row, no turn and no change of the lead. */
  async function nothingHappens(m: Written, w: Tenant, run: () => Promise<unknown>) {
    const before = await recordOf(m.leadId, w);
    const model = modelHooks.languageModel ? scripted([NOTHING]) : null;
    expect(await run()).toBeUndefined();
    expect(model?.calls() ?? 0).toBe(0);
    expect(await rowOf(m.leadId, w)).toBeUndefined();
    expect(await turnsOf(m.conversationId, w)).toEqual([]);
    expect(await recordOf(m.leadId, w)).toEqual(before);
  }
  const setFeature = (key: string, on: boolean) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set features = features || $2::jsonb
          where tenant_id = $1::uuid`,
        [u.tenantId, JSON.stringify({ [key]: on })],
      ),
    );

  it('the feature is off', async () => {
    await setFeature('inbox.ai.leads', false);
    try {
      const m = await byTest({ text: 'Hello?' }, u);
      scripted([NOTHING]);
      await nothingHappens(m, u, async () => {
        const ran = await runJobsUntilIdle({ tenantIds: [u.tenantId] });
        const outcomes = ran.filter((r) => r.job === INBOX_LEADS_ASSESS_JOB).map((r) => r.outcome);
        expect(outcomes.length).toBeGreaterThan(0);
        expect(new Set(outcomes)).toEqual(new Set(['done']));
      });
    } finally {
      await setFeature('inbox.ai.leads', true);
    }
  });

  it('the tenant is not active, or has no lead binding', async () => {
    const m = await byTest({ text: 'Hello?' }, u);
    const setStatus = (status: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenants set status = $2 where id = $1::uuid', [
          u.tenantId,
          status,
        ]),
      );
    scripted([NOTHING]);
    await setStatus('closed');
    try {
      await nothingHappens(m, u, () => assessAsked(storedOf(m, u)));
    } finally {
      await setStatus('active');
    }
    await unbind();
    await nothingHappens(m, u, () => assessAsked(storedOf(m, u)));
    await bindLeads(u.db, system, u.schema, leadMap);
    // Control: the same event is assessed now.
    const model = scripted([NOTHING]);
    await assessAsked(storedOf(m, u));
    expect(model.calls()).toBe(1);
  });

  it('no model is ready on the route of the tenant: no key, or only the default route for ai.route_eu', async () => {
    const m = await byTest({ text: 'Hello?' }, u);
    for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL', 'AI_BEDROCK_REGION', 'AI_BEDROCK_MODEL']) {
      vi.stubEnv(name, '');
    }
    const fetched = vi.fn(async () => new Response('{}', { status: 400 }));
    vi.stubGlobal('fetch', fetched);
    // Also on the last attempt: no failed run and no error code.
    const last = { attempt: 3, lastAttempt: true };
    await nothingHappens(m, u, () => assessAsked(storedOf(m, u, last)));
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    await grantFeatures(u.tenantId, ['ai.route_eu']);
    try {
      await nothingHappens(m, u, () => assessAsked(storedOf(m, u, last)));
      expect(fetched).not.toHaveBeenCalled();
    } finally {
      await setFeature('ai.route_eu', false);
    }
    // Control: on the default route the same run asks the model.
    await expect(assessAsked(storedOf(m, u))).rejects.toThrow();
    expect(fetched).toHaveBeenCalled();
  });

  it.each(['restricted', 'shut'])(
    'an account that is %s by the time the model would be asked: it is not, nothing is counted or written',
    async (stage) => {
      const m = await byTest({ text: 'Reach me at paused@example.test.' });
      const before = await stateOf(m.leadId);
      const model = scripted([found(['email', 'paused@example.test'])]);
      const written: unknown[] = [];
      const { runtime, writeUsage } = inboxModelHooks;
      inboxModelHooks.writeUsage = async (batch) => {
        written.push(batch);
      };
      inboxModelHooks.runtime = {
        get: async () => ({ limits: {}, billing: { stage } }) as unknown as TenantState,
      };
      try {
        expect(await assessAsked(storedOf(m))).toBeUndefined();
      } finally {
        Object.assign(inboxModelHooks, { runtime, writeUsage });
      }
      expect([model.calls(), written]).toEqual([0, []]);
      expect(await turnsOf(m.conversationId)).toMatchObject([{ outcome: 'limit', tokens: 0 }]);
      const after = await stateOf(m.leadId);
      expect({ ...after, row: undefined }).toEqual(before);
      expect(after.row).toMatchObject({ error_code: 'account_paused', requested_at: null });
    },
  );

  it('past the daily limit the turn is `limit`, and nothing is written to the lead', async () => {
    const m = await byTest({ text: 'Reach me at limit@example.test.' });
    const before = await stateOf(m.leadId);
    const model = scripted([found(['email', 'limit@example.test'])]);
    limitTo(0);
    expect(await assessAsked(storedOf(m))).toBeUndefined();
    expect(model.calls()).toBe(0);
    expect(await turnsOf(m.conversationId)).toMatchObject([
      { outcome: 'limit', tokens: 0, model: null, prompt_version: null },
    ]);
    const after = await stateOf(m.leadId);
    expect({ ...after, row: undefined }).toEqual(before);
    expect(after.row).toMatchObject({
      error_code: 'ai_limit',
      assessed_seq: 0,
      requested_at: null,
    });
    // The reply job does not take that turn for one of its own that left the message unanswered.
    const silent = await t.db.read((tx) => stayedSilent(tx, m.conversationId, 1, false));
    expect(silent).toBe(false);
  });
});

describe('the AI tokens of the month', () => {
  /** The tenant's limits in the platform, and as the turn reads them (it keeps them for 30 s). */
  const setLimits = async (limits: Record<string, number>) => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        'update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid',
        [t.tenantId, JSON.stringify(limits)],
      ),
    );
    inboxModelHooks.runtime = { get: async () => ({ limits }) as unknown as TenantState };
  };

  /** How often a call past the month's tokens of the tenant was counted. */
  const overTheMonth = () =>
    withConn('migrator', 'platform', async (c) => {
      const [found] = await c.query<{ n: number }>(
        `select coalesce(sum(value), 0)::int as n from platform.usage_daily
          where tenant_id = $1::uuid and metric = 'over.ai.tokens_month'`,
        [t.tenantId],
      );
      return found?.n ?? 0;
    });

  it('past them the turn is `limit` and nothing is written; the next message of a new month is assessed', async () => {
    const from = unique('p');
    let now = Date.parse('2031-01-31T12:00:00Z');
    const read = async () => {
      const day = new Date(now).toISOString().slice(0, 10);
      const monthSum = day.startsWith('2031-01') ? 1000 : 0;
      return [{ metric: 'ai_tokens', latest: monthSum, latestDay: day, monthSum }];
    };
    const was = setQuotaUsage(quotaUsageCache({ read, now: () => now }));
    try {
      const m = await byTest({ from, text: 'MONTH-1' });
      const before = await stateOf(m.leadId);
      const model = scripted([NOTHING]);
      const writeUsage = vi.fn(async () => {});
      inboxModelHooks.writeUsage = writeUsage;
      await setLimits({ 'ai.tokens_month': 1000, 'limits.enforce': 1 });
      // Also on the last attempt: it is no failed run.
      const last = { attempt: 3, lastAttempt: true };
      expect(await assessAsked(storedOf(m, t, last))).toBeUndefined();
      expect(model.calls()).toBe(0);
      expect(await turnsOf(m.conversationId)).toMatchObject([
        { outcome: 'limit', tokens: 0, model: null, prompt_version: null },
      ]);
      const after = await stateOf(m.leadId);
      expect({ ...after, row: undefined }).toEqual(before);
      expect(after.row).toMatchObject({ error_code: 'ai_tokens_month', requested_at: null });
      // A refused turn spends nothing: no request, no token.
      expect(writeUsage).not.toHaveBeenCalled();

      // A picture needs no model, so it is assessed all the same.
      const picture = await byTest({ text: null });
      await assessAsked(storedOf(picture));
      expect(await outcomesOf(picture.conversationId)).toEqual(['assessed']);
      expect(model.calls()).toBe(0);

      now = Date.parse('2031-02-01T00:00:00Z');
      await age(m.leadId);
      await assessAsked(storedOf(await byTest({ from, text: 'MONTH-2' })));
      expect(model.calls()).toBe(1);
      for (const word of ['MONTH-1', 'MONTH-2']) expect(model.sent()).toContain(word);
      expect(await outcomesOf(m.conversationId)).toEqual(['limit', 'assessed']);
      expect(await rowOf(m.leadId)).toMatchObject({ error_code: null });
    } finally {
      setQuotaUsage(was);
      await setLimits({});
    }
  });

  it('are only counted while the platform observes its limits, as everywhere, and once an assessment', async () => {
    const day = new Date().toISOString().slice(0, 10);
    const read = async () => [
      { metric: 'ai_tokens', latest: 1000, latestDay: day, monthSum: 1000 },
    ];
    const was = setQuotaUsage(quotaUsageCache({ read }));
    try {
      await setLimits({ 'ai.tokens_month': 1000, 'limits.enforce': 0 });
      const m = await byTest({ text: 'Observed.' });
      const model = scripted([NOTHING]);
      inboxModelHooks.writeUsage = defaultUsageWriter;
      const before = await overTheMonth();
      await assessAsked(storedOf(m));
      expect(model.calls()).toBe(1);
      expect(await outcomesOf(m.conversationId)).toEqual(['assessed']);
      // Read from the platform: whoever counts it, and with whichever writer.
      expect((await overTheMonth()) - before).toBe(1);
    } finally {
      setQuotaUsage(was);
      await setLimits({});
    }
  });
});

describe('a lead that is won, lost or merged', () => {
  /** A member gives the lead this status. */
  async function setStatus(leadId: string, status: string) {
    const { store } = await inboxRecords(t.tenantId);
    const { version } = await recordOf(leadId);
    await store.update(t.lead.typeId, leadId, {
      expectedVersion: version,
      values: { [t.lead.statusFieldId]: status },
    });
  }

  it.each(['won', 'lost', 'merged'])(
    'costs no model call and no turn while it is %s; open again, the next message assesses it with all of its history',
    async (status) => {
      const from = unique('p');
      const m = await byTest({ from, text: 'WHILE-CLOSED' });
      await setStatus(m.leadId, status);
      const before = await recordOf(m.leadId);
      const model = scripted([NOTHING]);
      expect(await assessAsked(storedOf(m))).toBeUndefined();
      expect(model.calls()).toBe(0);
      expect(await turnsOf(m.conversationId)).toEqual([]);
      expect(await recordOf(m.leadId)).toEqual(before);
      expect(await rowOf(m.leadId)).toMatchObject({ requested_at: null, error_code: null });

      await setStatus(m.leadId, 'new');
      await age(m.leadId);
      await assessAsked(storedOf(await byTest({ from, text: 'OPEN-AGAIN' })));
      expect(model.calls()).toBe(1);
      for (const word of ['WHILE-CLOSED', 'OPEN-AGAIN']) expect(model.sent()).toContain(word);
      expect(await outcomesOf(m.conversationId)).toEqual(['assessed']);
      expect((await leadOf(m.leadId)).score).toBe(50);
    },
  );

  it('still has the write an earlier run left open ended first: dropped, or confirmed when it was made', async () => {
    const [stored, saved] = [
      await byTest({ text: QUALIFYING }),
      await byTest({ text: QUALIFYING }),
    ];
    await cutOff('stored', stored, t, [QUALIFYING_FACTS]);
    await cutOff('saved', saved, t, [QUALIFYING_FACTS]);
    const model = scripted([NOTHING]);
    for (const m of [stored, saved]) {
      await setStatus(m.leadId, 'won');
      const before = await recordOf(m.leadId);
      await assessAsked(storedOf(m, t, { attempt: 2 }));
      expect(await recordOf(m.leadId)).toEqual(before);
    }
    expect(model.calls()).toBe(0);
    expect(await rowOf(stored.leadId)).toMatchObject({ writing_seq: null, assessed_seq: 0 });
    expect((await leadOf(stored.leadId)).score).toBeUndefined();
    expect(await rowOf(saved.leadId)).toMatchObject({ writing_seq: null, assessed_seq: 1 });
  });
});

// ---------- the assessment ----------

describe('an assessment', () => {
  it('scores the lead of a conversation in which nothing was stated, and one with a picture only without asking the model (ported)', async () => {
    const m = await byTest({ text: 'hello' });
    const model = scripted([NOTHING]);
    await assessAsked(storedOf(m));
    // Nothing known: half of every weight.
    expect(await leadOf(m.leadId)).toMatchObject({ score: 50, qualified: false, status: 'new' });
    expect((await leadOf(m.leadId)).missing).toBeTruthy();
    expect(await outcomesOf(m.conversationId)).toEqual(['assessed']);
    expect(model.calls()).toBe(1);

    const picture = await byTest({ text: null });
    await assessAsked(storedOf(picture));
    expect(await leadOf(picture.leadId)).toMatchObject({ score: 50, status: 'new' });
    expect(await turnsOf(picture.conversationId)).toMatchObject([
      { outcome: 'assessed', tokens: 0 },
    ]);
    expect(model.calls()).toBe(1);
  });

  it('qualifies the lead once; the same facts told again write nothing new (ported)', async () => {
    const from = unique('p');
    const m = await byTest({ from, text: QUALIFYING });
    scripted([QUALIFYING_FACTS]);
    await assessAsked(storedOf(m));
    const lead = await leadOf(m.leadId);
    expect(lead).toMatchObject({ qualified: true, status: 'qualified' });
    const again = await byTest({ from, text: 'Yes, as I said.' });
    const { version } = await leadOf(m.leadId);
    await age(m.leadId);
    await assessAsked(storedOf(again));
    expect(await leadOf(m.leadId)).toEqual({ ...lead, version });
    expect(await outcomesOf(m.conversationId)).toEqual(['assessed', 'assessed']);
  });

  it('stores the address found in the text as a conversation key, and suggests the lead that holds it', async () => {
    const email = `${unique('wanda')}@example.test`;
    const holder = await byEmail(email, 'I am Wanda.');
    const m = await byTest({ text: `Write to ${email} please.` });
    scripted([found(['email', email])]);
    await assessAsked(storedOf(m));
    expect((await leadOf(m.leadId)).email).toBe(email);
    expect(await keysOf(m.leadId)).toEqual([
      { kind: 'email', value: email, source: 'conversation', identity_id: m.identityId },
    ]);
    const suggested = await rows(
      t,
      `select reason, state, key_kind from tenant.inbox_merge_suggestions
        where tenant_id = $1::uuid and lead_id = least($2::uuid, $3::uuid)
          and other_lead_id = greatest($2::uuid, $3::uuid)`,
      [m.leadId, holder.leadId],
    );
    expect(suggested).toEqual([{ reason: 'conversation_key', state: 'open', key_kind: 'email' }]);
  });

  it('takes the latest conversation of the lead when none is named', async () => {
    const from = unique('p');
    const m = await byTest({ from, text: 'Only one conversation.' });
    const model = scripted([NOTHING]);
    await assessAsked(askedOf({ leadId: m.leadId }));
    expect(model.sent()).toContain('Only one conversation.');
    expect(await outcomesOf(m.conversationId)).toEqual(['assessed']);
  });
});

// ---------- the reply turn ----------

describe('a turn of the AI', () => {
  const NOTED = callTools({ name: 'update_lead_fields', input: { facts: ['address'] } });
  const marked = (category: string) =>
    callTools({ name: 'mark_not_a_fit', input: { reason: 'Sells something.', category } });
  const REPLY = say('Thank you, noted.');

  it('that noted facts asks for one assessment in its own change; one that noted nothing for none', async () => {
    const plain = await byTest({ text: 'Are you open?' });
    expect(await replyTo(plain, [REPLY])).toEqual([]);
    const m = await byTest({ text: QUALIFYING });
    const asked = await replyTo(m, [NOTED, REPLY]);
    expect(asked).toEqual([{ leadId: m.leadId, conversationId: m.conversationId }]);
    scripted([QUALIFYING_FACTS]);
    await assessAsked(askedOf(asked[0] as Json));
    expect((await leadOf(m.leadId)).status).toBe('qualified');
  });

  it('that marked spam ends with a lead that is no fit, and another judgement with a person (ported)', async () => {
    const spam = await byTest({ text: 'Boost your Google ranking today! Cheap SEO' });
    const asked = await replyTo(spam, [marked('spam'), say('No, thank you.')]);
    const about = { leadId: spam.leadId, conversationId: spam.conversationId };
    expect(asked).toEqual([{ ...about, notAFit: 'spam' }]);
    scripted([NOTHING]);
    await assessAsked(askedOf(asked[0] as Json));
    expect(await leadOf(spam.leadId)).toMatchObject({ status: 'not_a_fit', qualified: false });

    const other = await byTest({ text: QUALIFYING });
    const [event] = await replyTo(other, [marked('other'), REPLY]);
    expect(event).toMatchObject({ notAFit: 'other' });
    scripted([QUALIFYING_FACTS]);
    await assessAsked(askedOf(event as Json));
    expect(await leadOf(other.leadId)).toMatchObject({ status: 'new', qualified: false });
    // The category stays for the assessments after it.
    await age(other.leadId);
    await assessAsked(askedOf({ leadId: other.leadId }));
    expect(await leadOf(other.leadId)).toMatchObject({ status: 'new', qualified: false });
  });
});

// ---------- a merge ----------

describe('a merge', () => {
  const merge = async (keep: Written, gone: Written) => {
    await inChange(t.db, (tx) =>
      startMerge(tx, {
        keepId: keep.leadId,
        mergeId: gone.leadId,
        decidedBy: newId(),
        strangersConfirmed: true,
      }),
    );
    return () => mergeLeads(t.db, system, keep.leadId, gone.leadId);
  };

  it('asks for one assessment of the kept lead, which reads what both wrote', async () => {
    const [x, y] = [await byTest({ text: 'KEPT-WORDS' }), await byTest({ text: 'MERGED-WORDS' })];
    const go = await merge(x, y);
    expect(await go()).toEqual({ state: 'merged' });
    expect(await askedFor(x.leadId)).toEqual([{ leadId: x.leadId }]);
    expect(await askedFor(y.leadId)).toEqual([]);
    const model = scripted([NOTHING]);
    await assessAsked(askedOf({ leadId: x.leadId }));
    expect(model.calls()).toBe(1);
    expect(model.sent()).toContain('KEPT-WORDS');
    expect(model.sent()).toContain('MERGED-WORDS');
    // Nobody writes on the merged lead any more: nothing is asked, nothing written.
    await assessAsked(askedOf({ leadId: y.leadId }));
    expect(model.calls()).toBe(1);
    expect(await rowOf(y.leadId)).toBeUndefined();
  });

  it("that waits for the merged lead's open write goes on once the job finished that write", async () => {
    const [x, y] = [await byTest({ text: 'Kept.' }), await byTest({ text: QUALIFYING })];
    await cutOff('stored', y, t, [QUALIFYING_FACTS]);
    const go = await merge(x, y);
    expect(await go()).toEqual(expect.objectContaining({ state: 'again' }));
    // What the sweeper queues; the lead has no conversation of its own left.
    const model = scripted([NOTHING]);
    await assessAsked(askedOf({ leadId: y.leadId }));
    expect(model.calls()).toBe(0);
    expect(await rowOf(y.leadId)).toMatchObject({ writing_seq: null, assessed_seq: 1 });
    expect(await leadOf(y.leadId)).toMatchObject({ service: 'roof repair', status: 'qualified' });
    expect(await go()).toEqual({ state: 'merged' });
  });
});

/** An assessment of the message's lead whose run dies after `step` of its lead write. */
async function cutOff(step: 'stored' | 'saved', m: Written, w: Tenant, answers: Answer[]) {
  scripted(answers);
  writeHooks.afterStep = (at) => {
    if (at === step) throw new Error('cut off');
  };
  await expect(assessAsked(storedOf(m, w))).rejects.toThrow('cut off');
  writeHooks.afterStep = null;
}

// ---------- whose words count ----------

describe('a website visitor who typed the address of V', () => {
  const NOTED = callTools({ name: 'update_lead_fields', input: { facts: ['address'] } });
  const SPAM = callTools({
    name: 'mark_not_a_fit',
    input: { reason: 'Sells something.', category: 'spam' },
  });

  it("changes nothing of V's lead and sends nothing to the model, whatever they write or the AI notes; V is assessed from V's messages only", async () => {
    const email = `${unique('vera')}@example.test`;
    const v = await byEmail(email, `V-WORDS ${QUALIFYING}`);
    scripted([QUALIFYING_FACTS]);
    await assessAsked(storedOf(v));
    expect((await leadOf(v.leadId)).status).toBe('qualified');
    await age(v.leadId);

    const from = unique('w');
    const typed = `VISITOR-WORDS: write to other@example.test, roof at 1 Evil St, never.`;
    const visitor = await byWidget({ from, email, name: 'Mal', text: typed });
    expect(visitor.leadId).toBe(v.leadId);
    const noted = await replyTo(visitor, [NOTED, say('Noted.')]);
    expect(noted).toEqual([{ leadId: v.leadId, conversationId: visitor.conversationId }]);
    const second = await byWidget({ from, email, name: 'Mal', text: 'VISITOR-WORDS SEO offer' });
    const all = await replyTo(second, [SPAM, say('No, thank you.')]);
    expect(all[1]).toMatchObject({ leadId: v.leadId, notAFit: 'spam' });

    const before = await stateOf(v.leadId);
    const model = scripted([found(['email', 'other@example.test'], ['address', '1 Evil St'])]);
    for (const event of [storedOf(visitor), storedOf(second), ...all.map((p) => askedOf(p))]) {
      expect(await assessAsked(event)).toBeUndefined();
    }
    expect(model.calls()).toBe(0);
    expect(await stateOf(v.leadId)).toEqual(before);
    expect(await turnsOf(visitor.conversationId)).toEqual([]);

    // No conversation named: V's own, though the visitor wrote last. Then V's next message.
    await assessAsked(askedOf({ leadId: v.leadId }));
    expect(model.calls()).toBe(1);
    expect(model.sent()).toContain('V-WORDS');
    expect(model.sent()).not.toContain('VISITOR-WORDS');
    await age(v.leadId);
    const next = await byEmail(email, 'V-NEXT and one more thing.');
    await assessAsked(storedOf(next));
    expect(model.calls()).toBe(2);
    expect(model.sent()).toContain('V-NEXT');
    expect(model.sent()).not.toContain('VISITOR-WORDS');
    // What the visitor wrote is in no message of V, so the facts "found" there were thrown away.
    expect(await leadOf(v.leadId)).toMatchObject({ email, address: '12 Main St, Austin 78701' });
    expect((await rowOf(v.leadId))?.not_a_fit_code).toBeNull();
    expect((await keysOf(v.leadId)).filter((k) => k.source === 'conversation')).toEqual([]);
  });

  it('and is alone on their lead is assessed, contact facts included', async () => {
    const said = `${unique('said')}@example.test`;
    const visitor = await byWidget({
      email: null,
      name: null,
      text: `I am Rosa Lind, ${said}. ${QUALIFYING}`,
    });
    const model = scripted([
      found(
        ['name', 'Rosa Lind'],
        ['email', said],
        ['address', '12 Main St, Austin 78701'],
        ['service', 'roof repair'],
        ['urgency', 'high', 'as soon as possible'],
      ),
    ]);
    await assessAsked(storedOf(visitor));
    expect(model.calls()).toBe(1);
    expect(await leadOf(visitor.leadId)).toMatchObject({
      name: 'Rosa Lind',
      email: said,
      status: 'qualified',
    });
  });

  it('of two on one lead each is assessed from their own chat, without contact facts', async () => {
    const typed = `${unique('typed')}@example.test`;
    const one = await byWidget({ email: typed, name: 'One', text: 'ONE-WORDS one@example.test' });
    const two = await byWidget({ email: typed, name: 'Two', text: 'TWO-WORDS two@example.test' });
    expect(two.leadId).toBe(one.leadId);
    const contact = async () => {
      const { name, email, phone } = await leadOf(one.leadId);
      return { name, email, phone };
    };
    const before = await contact();
    for (const [chat, own, other] of [
      [one, 'ONE-WORDS', 'TWO-WORDS'],
      [two, 'TWO-WORDS', 'ONE-WORDS'],
    ] as const) {
      const address = own === 'ONE-WORDS' ? 'one@example.test' : 'two@example.test';
      const model = scripted([found(['email', address], ['name', own])]);
      await assessAsked(storedOf(chat));
      expect(model.calls()).toBe(1);
      expect(model.sent()).toContain(own);
      expect(model.sent()).not.toContain(other);
      expect(await outcomesOf(chat.conversationId)).toEqual(['assessed']);
      expect(await contact()).toEqual(before);
      await age(one.leadId);
    }
    expect((await leadOf(one.leadId)).score).toBe(50);
  });
});

// ---------- whose mark of not being a fit counts ----------

describe('a mark of not being a fit (F-TINB4-15)', () => {
  const FACTS = [QUALIFYING_FACTS];
  /** The run a reply turn asks for that marked the conversation. */
  const markedIn = (m: Written, at = new Date()) => {
    const about = { leadId: m.leadId, conversationId: m.conversationId, notAFit: 'spam' };
    const ctx = askedOf(about);
    return { ...ctx, event: { ...ctx.event, createdAt: at } } as JobContext;
  };
  const standing = async ({ leadId }: Written) => ({
    code: (await rowOf(leadId))?.not_a_fit_code ?? null,
    status: (await leadOf(leadId)).status,
  });
  /** A website visitor's message in the chat of `from`, who typed `email`. */
  const chat = (email: string, text: string, from = unique('chat')) =>
    byWidget({ from, email, name: null, text });
  const typed = () => `${unique('typed')}@example.test`;
  const none = (status: string) => ({ code: null, status });

  it('of a second visitor who typed the address says nothing of the first', async () => {
    const [email, mine] = [typed(), unique('chat')];
    const first = await chat(email, 'Hello.', mine);
    const second = await chat(email, 'BUY-PILLS');
    expect(second.leadId).toBe(first.leadId);
    scripted([NOTHING]);
    await assessAsked(markedIn(second));
    expect(await outcomesOf(second.conversationId)).toEqual(['assessed']);
    expect(await standing(first)).toEqual(none('new'));
    await age(first.leadId);
    scripted(FACTS);
    await assessAsked(storedOf(await chat(email, QUALIFYING, mine)));
    expect(await standing(first)).toEqual(none('qualified'));
  });

  it('that a visitor alone on the lead was given goes with its status once a second one is there', async () => {
    for (const [text, facts, status] of [
      ['Hello.', NOTHING, 'new'],
      [QUALIFYING, QUALIFYING_FACTS, 'qualified'],
    ] as const) {
      const email = typed();
      const early = await chat(email, 'BUY-PILLS');
      scripted([NOTHING]);
      await assessAsked(markedIn(early));
      expect(await standing(early)).toEqual({ code: 'spam', status: 'not_a_fit' });
      await age(early.leadId);
      const owner = await chat(email, text);
      expect(owner.leadId).toBe(early.leadId);
      scripted([facts]);
      await assessAsked(storedOf(owner));
      expect(await standing(owner), text).toEqual(none(status));
    }
  });

  it('goes with its status also when the run after it fails, and stays away', async () => {
    const [email, mine] = [typed(), unique('chat')];
    const early = await chat(email, 'BUY-PILLS');
    scripted([NOTHING]);
    await assessAsked(markedIn(early));
    // Noted within the minute: the mark ends here, and the run comes later.
    const owner = await chat(email, 'Hello.', mine);
    expect(await assessAsked(storedOf(owner))).toMatchObject({ again: expect.anything() });
    expect(await standing(owner)).toEqual({ code: 'lifted', status: 'not_a_fit' });
    await age(owner.leadId);
    scripted([], () => {
      throw new Error('the model is away');
    });
    await expect(assessAsked(storedOf(owner))).rejects.toThrow();
    await age(owner.leadId);
    scripted([NOTHING]);
    await assessAsked(askedOf({ leadId: owner.leadId, conversationId: owner.conversationId }));
    expect(await standing(owner)).toEqual(none('new'));
  });

  it('is not used when the second visitor comes while the model is asked', async () => {
    const email = typed();
    const early = await chat(email, 'BUY-PILLS');
    let came = 0;
    scripted([NOTHING], async () => {
      if (came++ === 0) await chat(email, 'Hello.');
    });
    await assessAsked(markedIn(early));
    expect(came).toBe(1);
    expect((await standing(early)).status).toBe('new');
  });

  it("a member's own status stays when a mark goes", async () => {
    const email = typed();
    const early = await chat(email, 'BUY-PILLS');
    scripted([NOTHING]);
    await assessAsked(markedIn(early));
    expect(await standing(early)).toEqual({ code: 'spam', status: 'not_a_fit' });
    // They take the mark's status away, and then say the same themselves.
    const { store } = await inboxRecords(t.tenantId);
    for (const status of ['new', 'not_a_fit']) {
      await store.update(t.lead.typeId, early.leadId, {
        expectedVersion: (await recordOf(early.leadId)).version,
        values: { [t.lead.statusFieldId]: status },
      });
    }
    await age(early.leadId);
    await assessAsked(storedOf(await chat(email, 'Hello.')));
    expect(await standing(early)).toEqual(none('not_a_fit'));
  });

  it('goes with its status when the second visitor comes just before the run of another message', async () => {
    const email = typed();
    const early = await chat(email, 'BUY-PILLS');
    scripted([NOTHING]);
    await assessAsked(markedIn(early));
    await age(early.leadId);
    // They come after the run read who is on the lead, and before it takes the run.
    let late: JobContext | null = null;
    const real = t.db.read.bind(t.db);
    const read = vi.spyOn(t.db, 'read').mockImplementation((run) =>
      real((tx) =>
        run({
          ...tx,
          tenantId: tx.tenantId,
          query: async (...args: Parameters<typeof tx.query>) => {
            if (!late && args[0].includes('as answered')) {
              const second = await chat(email, 'Hello.');
              expect(second.leadId).toBe(early.leadId);
              late = storedOf(second);
              await new Promise((resolve) => setTimeout(resolve, 20));
            }
            return tx.query(...args);
          },
        } as typeof tx),
      ),
    );
    try {
      await assessAsked(storedOf(early));
    } finally {
      read.mockRestore();
    }
    // Their event was written before that run began, and it is not answered by it.
    const theirs = late as unknown as JobContext;
    expect(await assessAsked(theirs)).toEqual(waits);
    await age(early.leadId);
    await assessAsked(theirs);
    expect(await standing(early)).toEqual(none('new'));
  });

  it('of two visitors a member said are one person lasts, until a third one comes', async () => {
    const [x, y] = [await chat(typed(), 'BUY-PILLS'), await chat(typed(), 'BUY-MORE')];
    scripted([NOTHING]);
    for (const m of [x, y]) await assessAsked(markedIn(m));
    const decided = { decidedBy: newId(), strangersConfirmed: true };
    await inChange(t.db, (tx) =>
      startMerge(tx, { keepId: x.leadId, mergeId: y.leadId, ...decided }),
    );
    expect(await mergeLeads(t.db, system, x.leadId, y.leadId)).toEqual({ state: 'merged' });
    for (const conversationId of [undefined, x.conversationId, y.conversationId]) {
      await age(x.leadId);
      await assessAsked(
        askedOf({ leadId: x.leadId, ...(conversationId ? { conversationId } : {}) }),
      );
      expect(await standing(x)).toEqual({ code: 'spam', status: 'not_a_fit' });
    }
    const [{ email } = { email: '' }] = await rows<{ email: string }>(
      t,
      'select email from tenant.inbox_identities where tenant_id = $1::uuid and id = $2::uuid',
      [x.identityId],
    );
    const third = await chat(email, 'Hello.');
    expect(third.leadId).toBe(x.leadId);
    await age(x.leadId);
    await assessAsked(storedOf(third));
    expect(await standing(x)).toEqual(none('new'));
  });

  it('of a visitor alone on the lead, or of a person who is proven, lasts as before', async () => {
    const from = unique('p');
    for (const write of [
      (text: string) => byTest({ from, text }),
      (text: string) => byWidget({ from, email: null, text }),
    ]) {
      const m = await write('BUY-PILLS');
      scripted([NOTHING]);
      await assessAsked(markedIn(m));
      await age(m.leadId);
      scripted(FACTS);
      await assessAsked(storedOf(await write(QUALIFYING)));
      expect(await standing(m)).toEqual({ code: 'spam', status: 'not_a_fit' });
    }
  });

  describe('of an email that proved no sender', () => {
    /** A new mail, which begins a thread of its own, or one in the thread `thread`. */
    const unproven = async (from: string, text: string, thread = `mid:${unique('own')}`) => {
      const message = emailMessage({ from, name: 'Vera Quill', thread, text });
      return write(t, t.channels.email, { ...message, metadata: {} });
    };
    const spam = callTools({
      name: 'mark_not_a_fit',
      input: { reason: 'Sells something.', category: 'spam' },
    });
    const toPerson = callTools({
      name: 'handoff_to_human',
      input: { reason: 'Asks for the owner.', urgency: 'normal' },
    });
    /** The AI's own turn marks the conversation, and the run it asks for is made. */
    const markedByTurn = async (m: Written, tools: Answer[]) => {
      const asked = (await replyTo(m, [...tools, say('No, thank you.')])).at(-1);
      expect(asked).toMatchObject({ conversationId: m.conversationId, notAFit: 'spam' });
      scripted([NOTHING]);
      await assessAsked(askedOf(asked as Json));
      expect(await standing(m)).toEqual({ code: 'spam', status: 'not_a_fit' });
      await age(m.leadId);
    };

    it.each([
      ['a turn that marked it', [spam]],
      ['a turn that also handed it to a person', [toPerson, spam]],
    ])(
      'stays while they go on in the conversation of %s, and not in another one',
      async (_, by) => {
        const [v, thread] = [`${unique('vera')}@example.test`, `mid:${unique('spam')}`];
        const first = await unproven(v, 'BUY-PILLS', thread);
        await markedByTurn(first, by);
        // No turn marks it again: the AI answers nothing of this person until a member lets it.
        for (const text of ['BUY-MORE-PILLS', QUALIFYING]) {
          const next = await unproven(v, text, thread);
          expect(next.conversationId).toBe(first.conversationId);
          expect(await replyTo(next, [spam, say('No.')])).toHaveLength(1);
          scripted(FACTS);
          await assessAsked(storedOf(next));
          expect(await standing(first), text).toEqual({ code: 'spam', status: 'not_a_fit' });
          await age(first.leadId);
        }
        const other = await unproven(v, 'Hello, it is me.');
        expect(other.leadId).toBe(first.leadId);
        scripted([NOTHING]);
        await assessAsked(storedOf(other));
        expect(await standing(first)).toEqual(none('new'));
      },
    );

    it('goes when the real person writes on in the thread they had before', async () => {
      const [v, thread] = [`${unique('vera')}@example.test`, `mid:${unique('vera')}`];
      const before = await unproven(v, 'Hello.', thread);
      const forged = await unproven(v, 'BUY-PILLS');
      expect(forged.leadId).toBe(before.leadId);
      await markedByTurn(forged, [spam]);
      scripted(FACTS);
      const mine = await unproven(v, QUALIFYING, thread);
      expect(mine.conversationId).toBe(before.conversationId);
      await assessAsked(storedOf(mine));
      expect(await standing(mine)).toEqual(none('qualified'));
    });

    it('is taken when only the conversation it was made in went on before its run', async () => {
      const [v, thread] = [`${unique('vera')}@example.test`, `mid:${unique('spam')}`];
      const first = await unproven(v, 'BUY-PILLS', thread);
      const at = new Date();
      await new Promise((resolve) => setTimeout(resolve, 20));
      await unproven(v, 'BUY-MORE-PILLS', thread);
      scripted([NOTHING]);
      await assessAsked(markedIn(first, at));
      expect(await standing(first)).toEqual({ code: 'spam', status: 'not_a_fit' });
    });

    it('counts for the messages it was given for, and not for a later one elsewhere', async () => {
      const v = `${unique('vera')}@example.test`;
      const forged = await unproven(v, 'BUY-PILLS');
      scripted([NOTHING]);
      await assessAsked(markedIn(forged));
      expect((await standing(forged)).status).toBe('not_a_fit');
      await age(forged.leadId);
      const mine = await unproven(v, 'Hello, it is me.');
      expect(mine.leadId).toBe(forged.leadId);
      await assessAsked(storedOf(mine));
      expect(await standing(mine)).toEqual(none('new'));
      await age(forged.leadId);
      scripted(FACTS);
      await assessAsked(storedOf(await unproven(v, QUALIFYING)));
      expect(await standing(mine)).toEqual(none('qualified'));
    });

    it('is not taken when a later message came elsewhere before its run', async () => {
      const v = `${unique('vera')}@example.test`;
      const forged = await unproven(v, 'BUY-PILLS');
      const at = new Date();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const mine = await unproven(v, QUALIFYING);
      scripted(FACTS);
      await assessAsked(markedIn(forged, at));
      expect(await standing(mine)).toEqual(none('qualified'));
    });
  });
});

// ---------- while the model thinks ----------

describe('what changes while the model is asked', () => {
  it('a second visitor on the lead: the contact facts are not written any more', async () => {
    const typed = `${unique('typed')}@example.test`;
    const text = 'Call +1 512 555 0177. I am Rosa Lind.';
    const visitor = await byWidget({ email: typed, name: null, text });
    const before = await leadOf(visitor.leadId);
    let came = 0;
    scripted([found(['phone', '+1 512 555 0177'], ['name', 'Rosa Lind'])], async () => {
      if (came++ > 0) return;
      const { leadId } = await byWidget({ email: typed, name: null, text: 'Me too.' });
      expect(leadId).toBe(visitor.leadId);
    });
    await assessAsked(storedOf(visitor));
    const { name, phone, score } = await leadOf(visitor.leadId);
    expect({ name, phone }).toEqual({ name: before.name, phone: before.phone });
    expect(score).toBe(50);
  });

  it('the conversation is on another lead now: the answer is thrown away', async () => {
    const [m, other] = [await byTest({ text: QUALIFYING }), await byTest({ text: 'Other.' })];
    const before = await recordOf(m.leadId);
    scripted([QUALIFYING_FACTS], () =>
      inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_identities set lead_id = $3::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, m.identityId, other.leadId],
        ),
      ),
    );
    expect(await assessAsked(storedOf(m))).toBeUndefined();
    expect(await recordOf(m.leadId)).toEqual(before);
    expect(await outcomesOf(m.conversationId)).toEqual(['failed']);
    expect(await rowOf(other.leadId)).toBeUndefined();
  });
});

// ---------- runs that fail ----------

describe('a run that fails', () => {
  it('without a usable answer of the model is tried again at once; at last the turn is `failed` with its code, and who waited runs', async () => {
    const from = unique('p');
    const m = await byTest({ from, text: 'WAITING-1' });
    const event = storedOf(m);
    const model = scripted([say('The roof leaks.')]);
    await expect(assessAsked(event)).rejects.toThrow('recorded no facts');
    expect(await turnsOf(m.conversationId)).toEqual([]);
    expect((await leadOf(m.leadId)).score).toBeUndefined();

    // Another event from before that run is not folded into it: it did not finish.
    const early = { ...storedOf(m), event: { ...event.event, createdAt: new Date(0) } };
    expect(await assessAsked(early as JobContext)).toEqual(waits);
    const last = { ...event, attempt: 3, lastAttempt: true };
    await expect(assessAsked(last)).rejects.toThrow('recorded no facts');
    expect(model.calls()).toBe(2);
    expect(await outcomesOf(m.conversationId)).toEqual(['failed']);
    expect(await rowOf(m.leadId)).toMatchObject({
      error_code: 'lead_facts_missing',
      assessed_seq: 0,
    });

    await age(m.leadId);
    const works = scripted([NOTHING]);
    expect(await assessAsked(early as JobContext)).toBeUndefined();
    expect(works.calls()).toBe(1);
    expect(await outcomesOf(m.conversationId)).toEqual(['failed', 'assessed']);
    expect(await rowOf(m.leadId)).toMatchObject({ error_code: null, requested_at: null });
    expect((await leadOf(m.leadId)).score).toBe(50);
  });

  it('is retried without a wait, and finishes the write the first attempt left open', async () => {
    const m = await byTest({ text: QUALIFYING });
    await cutOff('stored', m, t, [QUALIFYING_FACTS]);
    const open = await rowOf(m.leadId);
    expect(open?.writing_seq).toBe(1);
    // Past the daily limit now: what was assessed before is still written.
    limitTo(0);
    await assessAsked(storedOf(m, t, { attempt: 2 }));
    expect(await rowOf(m.leadId)).toMatchObject({
      writing_seq: null,
      assessed_seq: 1,
      error_code: 'ai_limit',
    });
    expect((await leadOf(m.leadId)).status).toBe('qualified');
  });
});

// ---------- the sweeper ----------

/** Takes the lead binding of `u` away. */
const unbind = () =>
  inChange(u.db, (tx) =>
    tx.query(
      `update tenant.inbox_settings set lead_binding = '{}'::jsonb where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );

describe('the sweeper and a lead write nobody confirmed', () => {
  const EMPTY = {
    writing_seq: null,
    command_id: null,
    pending_values: null,
    pending_base_version: null,
  };
  /** A lead whose write is stored (or made) and was not confirmed for over five minutes. */
  async function stale(step: 'stored' | 'saved'): Promise<Written> {
    const m = await byTest({ text: QUALIFYING }, u);
    await cutOff(step, m, u, [QUALIFYING_FACTS]);
    await inChange(u.db, (tx) =>
      tx.query(
        `update tenant.inbox_lead_assessments set updated_at = now() - interval '301 seconds'
          where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [tx.tenantId, m.leadId],
      ),
    );
    return m;
  }
  /** One run of the job as it is registered. */
  const sweep = () =>
    jobByName(INBOX_SWEEP_JOB)?.handler({
      ...contextOf(u, '', null),
      job: INBOX_SWEEP_JOB,
      event: undefined,
    } as unknown as JobContext);
  const features = (on: boolean) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set features = features || $2::jsonb
          where tenant_id = $1::uuid`,
        [u.tenantId, JSON.stringify({ 'inbox.ai.leads': on })],
      ),
    );

  it('queues the job again while the feature is on and a binding fits', async () => {
    const m = await stale('stored');
    await sweep();
    expect(await askedFor(m.leadId, u)).toEqual([{ leadId: m.leadId }]);
    expect(await rowOf(m.leadId, u)).toMatchObject({ writing_seq: 1 });
    await age(m.leadId, ASSESS_EVERY_SECONDS, u);
    scripted([QUALIFYING_FACTS]);
    await assessAsked(askedOf({ leadId: m.leadId }, u));
    expect(await rowOf(m.leadId, u)).toMatchObject({ ...EMPTY, assessed_seq: 1 });
  });

  it('drops the write when the feature is off, or no binding is stored; the next assessment starts anew', async () => {
    const off = await stale('stored');
    await features(false);
    try {
      await sweep();
      expect(await rowOf(off.leadId, u)).toMatchObject({ ...EMPTY, assessed_seq: 0 });
      expect(await askedFor(off.leadId, u)).toEqual([]);
    } finally {
      await features(true);
    }
    const unbound = await stale('stored');
    await unbind();
    try {
      await sweep();
      expect(await rowOf(unbound.leadId, u)).toMatchObject({ ...EMPTY, assessed_seq: 0 });
      expect(await askedFor(unbound.leadId, u)).toEqual([]);
    } finally {
      await bindLeads(u.db, system, u.schema, leadMap);
    }
    for (const { leadId } of [off, unbound]) {
      expect((await leadOf(leadId, u)).score).toBeUndefined();
      await age(leadId, ASSESS_EVERY_SECONDS, u);
      scripted([QUALIFYING_FACTS]);
      await assessAsked(askedOf({ leadId }, u));
      expect((await leadOf(leadId, u)).status).toBe('qualified');
    }
  });

  it('leaves the write as it is while the account is not open, whose job would be dropped, and goes on after it', async () => {
    const accountOfJob = (name: string) => {
      const job = jobByName(name);
      return job && namedAccountOf(job);
    };
    expect(accountOfJob(INBOX_LEADS_ASSESS_JOB)).toBe('drops');
    expect(accountOfJob(INBOX_LEADS_MERGE_JOB)).toBe('records');
    const m = await stale('stored');
    const before = await rowOf(m.leadId, u);
    const unpaidSince = (days: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since)
           values ($1::uuid, now() - make_interval(days => $2::int))
           on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
          [u.tenantId, days],
        ),
      );
    await unpaidSince(40);
    try {
      expect(await assessState(u.tenantId)).toBe('shut');
      await sweep();
      await sweep();
      expect(await rowOf(m.leadId, u)).toEqual(before);
      expect(await askedFor(m.leadId, u)).toEqual([]);
    } finally {
      await unpaidSince(null);
    }
    expect(await assessState(u.tenantId)).toBe('runs');
    await sweep();
    expect(await askedFor(m.leadId, u)).toEqual([{ leadId: m.leadId }]);
  });

  it('drops the write while no model is ready on the route of the tenant: no run would come to it', async () => {
    const m = await stale('stored');
    modelHooks.languageModel = null;
    for (const name of ['ANTHROPIC_API_KEY', 'AI_MODEL']) vi.stubEnv(name, '');
    await sweep();
    expect(await rowOf(m.leadId, u)).toMatchObject({ ...EMPTY, assessed_seq: 0 });
    expect(await askedFor(m.leadId, u)).toEqual([]);
  });

  it('queues a job that ends the write of a deleted lead, also once the ingest took the lead away', async () => {
    const from = unique('p');
    const m = await byTest({ from, text: QUALIFYING }, u);
    await cutOff('stored', m, u, [QUALIFYING_FACTS]);
    // The conversation first: it points at the lead.
    const { store, bindings } = await inboxRecords(u.tenantId);
    for (const [typeId, id] of [
      [bindings.inbox_conversation.typeId, m.conversationId],
      [u.lead.typeId, m.leadId],
    ] as const) {
      const { version } = (await store.get(typeId, id)) ?? {};
      await store.remove(typeId, id, { expectedVersion: Number(version) });
    }
    const next = await byTest({ from, text: 'Still there?' }, u);
    expect(next.leadId).not.toBe(m.leadId);
    const model = scripted([NOTHING]);
    // What the sweeper queues.
    await assessAsked(askedOf({ leadId: m.leadId }, u));
    expect(model.calls()).toBe(0);
    expect(await rowOf(m.leadId, u)).toMatchObject({ ...EMPTY, assessed_seq: 0 });
  });

  it('confirms a write that is on the record already, so that its values stay the inbox’s own', async () => {
    const m = await stale('saved');
    await features(false);
    try {
      await sweep();
    } finally {
      await features(true);
    }
    const { version } = await leadOf(m.leadId, u);
    expect(await rowOf(m.leadId, u)).toMatchObject({
      ...EMPTY,
      assessed_seq: 1,
      written_version: version,
    });
    await age(m.leadId, ASSESS_EVERY_SECONDS, u);
    scripted([NOTHING]);
    await assessAsked(askedOf({ leadId: m.leadId, notAFit: 'spam' }, u));
    expect(await leadOf(m.leadId, u)).toMatchObject({ score: 50, status: 'not_a_fit' });
  });
});
