// The leads of a company whose offer leaves out a kind of record the inbox writes (TOF1S07a;
// docs/design/part-42.md 4.4): the system assesses none and merges none, asks no model and starts no
// run again and again; once the company has the kinds the sweep goes on where they stood. The offers
// are the test's own; the model is a mock.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../src/adapters/model.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { registerInboxJobs } from '../../src/inbox/jobs.ts';
import { bindLeads, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { assessAsked } from '../../src/inbox/leads/job.ts';
import { mergeSuggested } from '../../src/inbox/leads/jobs.ts';
import {
  INBOX_LEADS_ASSESS_JOB,
  INBOX_LEADS_MERGE_JOB,
  suggestMerge,
} from '../../src/inbox/leads/match.ts';
import { startMerge } from '../../src/inbox/leads/merge.ts';
import type { StageChannel } from '../../src/inbox/stage.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { INBOX_SWEEP_JOB, sweepInbox } from '../../src/inbox/sweep.ts';
import { callTools } from '../inbox/ai/conversations.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  recordsOf,
  rows,
  shareKey,
  testMessage,
  unique,
} from '../inbox/support.ts';
import { onKinds, putOn } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const KINDS = ['contact', 'task'];
const system = { userId: null, staffId: null, requestId: 'offer-leads-test' };
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;

let t: InboxTenant;
let channel: StageChannel;
const model = new MockLanguageModelV4({
  doGenerate: async () => callTools({ name: 'record_lead_facts', input: { facts: [] } }),
});

beforeAll(async () => {
  resetJobs();
  registerInboxJobs();
  t = await inboxTenant('ofleads');
  await grantFeatures(t.tenantId, ['inbox.ai.leads']);
  await bindLeads(t.db, system, t.schema, leadMap);
  channel = await addChannel(t, 'test');
  modelHooks.languageModel = model;
}, 60_000);
afterAll(async () => {
  modelHooks.languageModel = null;
  resetJobs();
  await purgeTenant(t.tenantId);
  await closeConnections();
  vi.resetModules();
}, 60_000);

/** The context of a run of `job`, for an event of `topic`. */
function contextOf(job: string, topic?: string, payload?: Json): JobContext {
  const eventId = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    ...(topic === undefined || payload === undefined
      ? {}
      : { event: { id: eventId, topic, payload, createdAt: new Date() } }),
    idempotencyKey: `${job}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** A message of a new sender, as the ingest stores it. */
async function write(email: string): Promise<{ messageId: string; leadId: string }> {
  const message = testMessage({ from: unique('p'), email, text: 'Can you help me?' });
  const { messageId } = await stageInbound(t.db, channel, message);
  await ingestStaged(jobContext(t, messageId));
  const [row] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.state = 'stored'`,
    [messageId],
  );
  if (!row) throw new Error('the message is not stored');
  return { messageId, leadId: row.lead_id };
}

/** How many events of `topic` the company has whose payload names `value` as `name`. */
async function asked(topic: string, name: string, value: string): Promise<number> {
  const [row] = await rows<{ n: number }>(
    t,
    `select count(*)::int as n from tenant.outbox
      where tenant_id = $1::uuid and topic = $2 and payload->>$3 = $4`,
    [topic, name, value],
  );
  return row?.n ?? -1;
}

/** One sweep after everything that waits has waited for an hour. */
async function sweepLater(): Promise<void> {
  await inChange(t.db, async (tx) => {
    for (const table of ['inbox_merge_suggestions', 'inbox_lead_assessments']) {
      await tx.query(
        `update tenant.${table} set updated_at = now() - interval '1 hour'
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      );
    }
  });
  await sweepInbox(contextOf(INBOX_SWEEP_JOB));
}

describe('while the offer leaves out the kinds of the inbox', () => {
  it('two leads with one proven address are not merged, and nothing is asked again; with the kinds they are', async () => {
    const first = await write(`${unique('one')}@merge.test`);
    const second = await write(`${unique('two')}@merge.test`);
    // The channel proves one address for both: they are one person.
    await shareKey(t, first.leadId, second.leadId);
    const id = await inChange(t.db, (tx) =>
      suggestMerge(tx, {
        leadId: first.leadId,
        otherLeadId: second.leadId,
        reason: 'shared_channel_key',
        keyKind: 'email',
      }),
    );
    if (id === null) throw new Error('no suggestion');
    const pair = async () => {
      const [row] = await rows<{ state: string }>(
        t,
        `select state from tenant.inbox_merge_suggestions
          where tenant_id = $1::uuid and id = $2::uuid`,
        [id],
      );
      return row;
    };
    const topic = `job.${INBOX_LEADS_MERGE_JOB}`;
    const merge = () =>
      mergeSuggested(contextOf(INBOX_LEADS_MERGE_JOB, topic, { suggestionId: id }));

    await onKinds(t.tenantId, KINDS);
    const before = await recordsOf(t, 'lead');
    const events = await asked(topic, 'suggestionId', id);
    expect(await merge()).toBeUndefined();
    expect(await pair()).toMatchObject({ state: 'open' });
    expect(await recordsOf(t, 'lead')).toEqual(before);
    await sweepLater();
    await sweepLater();
    expect(await asked(topic, 'suggestionId', id)).toBe(events);

    // One that was begun before the offer stays where it is, too.
    await putOn(t.tenantId, null);
    await merge();
    expect(await pair()).toMatchObject({ state: 'merging' });
    const begun = await asked(topic, 'suggestionId', id);
    await onKinds(t.tenantId, KINDS);
    await merge();
    expect(await pair()).toMatchObject({ state: 'merging' });
    expect(await recordsOf(t, 'lead')).toEqual(before);
    await sweepLater();
    expect(await asked(topic, 'suggestionId', id)).toBe(begun);

    await putOn(t.tenantId, null);
    await sweepLater();
    expect(await asked(topic, 'suggestionId', id)).toBe(begun + 1);
    await merge();
    expect(await pair()).toMatchObject({ state: 'merged' });
  });

  it('a merge a member decided on stays decided, and goes on once the kinds are there', async () => {
    const keep = await write(`${unique('keep')}@merge.test`);
    const gone = await write(`${unique('gone')}@merge.test`);
    const by = newId();
    const { suggestionId } = await inChange(t.db, (tx) =>
      startMerge(tx, {
        keepId: keep.leadId,
        mergeId: gone.leadId,
        decidedBy: by,
        strangersConfirmed: true,
      }),
    );
    const merge = () =>
      mergeSuggested(
        contextOf(INBOX_LEADS_MERGE_JOB, `job.${INBOX_LEADS_MERGE_JOB}`, { suggestionId }),
      );
    const pair = () =>
      rows(
        t,
        `select state, decided_by, keep_lead_id from tenant.inbox_merge_suggestions
          where tenant_id = $1::uuid and id = $2::uuid`,
        [suggestionId],
      );
    const decided = { decided_by: by, keep_lead_id: keep.leadId };
    await onKinds(t.tenantId, KINDS);
    await merge();
    expect(await pair()).toEqual([{ ...decided, state: 'merging' }]);
    await putOn(t.tenantId, null);
    await merge();
    expect(await pair()).toEqual([{ ...decided, state: 'merged' }]);
  });

  it('a lead is not assessed and no model is asked; with the kinds it is', async () => {
    const one = await write(`${unique('one')}@merge.test`);
    const assess = () =>
      assessAsked(
        contextOf(INBOX_LEADS_ASSESS_JOB, INBOX_MESSAGE_STORED, {
          messageId: one.messageId,
          direction: 'in',
        }),
      );
    await onKinds(t.tenantId, KINDS);
    const calls = model.doGenerateCalls.length;
    expect(await assess()).toBeUndefined();
    expect(model.doGenerateCalls).toHaveLength(calls);
    const assessed = () =>
      rows(
        t,
        `select lead_id from tenant.inbox_lead_assessments
          where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [one.leadId],
      );
    expect(await assessed()).toEqual([]);

    await putOn(t.tenantId, null);
    await assess();
    expect(model.doGenerateCalls.length).toBeGreaterThan(calls);
    expect(await assessed()).toHaveLength(1);
  });

  it('a write of an assessment that was cut off is not started again until the kinds are there', async () => {
    const one = await write(`${unique('cut')}@merge.test`);
    await assessAsked(
      contextOf(INBOX_LEADS_ASSESS_JOB, INBOX_MESSAGE_STORED, {
        messageId: one.messageId,
        direction: 'in',
      }),
    );
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_lead_assessments
            set writing_seq = assessed_seq + 1, command_id = $3::uuid, pending_values = '{}'::jsonb,
                pending_base_version = 1
          where tenant_id = $1::uuid and lead_id = $2::uuid`,
        [tx.tenantId, one.leadId, newId()],
      ),
    );
    const topic = `job.${INBOX_LEADS_ASSESS_JOB}`;
    const events = await asked(topic, 'leadId', one.leadId);
    await onKinds(t.tenantId, KINDS);
    await sweepLater();
    expect(await asked(topic, 'leadId', one.leadId)).toBe(events);
    await putOn(t.tenantId, null);
    await sweepLater();
    expect(await asked(topic, 'leadId', one.leadId)).toBe(events + 1);
  });
});
