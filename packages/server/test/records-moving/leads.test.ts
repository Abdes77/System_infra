// TS10B, ninth merge of main: the assessment and the merge of leads (TINB4) while the type of the leads
// or of the conversations is being moved. An assessment asks no model for a lead it could not write,
// and one that is refused half-way is no failed turn, also on the last attempt; a merge goes on where
// it stood. The move is a real placement row in `switching`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { RecordTypeMovingError } from '@erp/records';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../src/adapters/model.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { bindLeads, type LeadBinding, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { assessAsked } from '../../src/inbox/leads/job.ts';
import { INBOX_LEADS_ASSESS_JOB } from '../../src/inbox/leads/match.ts';
import { mergeLeads, startMerge } from '../../src/inbox/leads/merge.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import { callTools } from '../inbox/ai/conversations.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  rows,
  testMessage,
  unique,
} from '../inbox/support.ts';

const actor = { userId: null, staffId: null, requestId: 'leads-moving-test' };
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;

let t: InboxTenant;
let lead: LeadBinding;
let channel: StageChannel;
const moving = new Set<string>();
const defaultRuntime = inboxModelHooks.runtime;

beforeAll(async () => {
  t = await inboxTenant('inmoves');
  await grantFeatures(t.tenantId, ['inbox.ai.leads']);
  lead = await bindLeads(t.db, actor, t.schema, leadMap);
  channel = await addChannel(t, 'test');
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
}, 60_000);
afterEach(async () => {
  modelHooks.languageModel = null;
  for (const typeId of moving) await moves(typeId, false);
});
afterAll(() => {
  inboxModelHooks.runtime = defaultRuntime;
});

/** The type begins to move, as the migrator writes it; or it is over. */
async function moves(typeId: string, begins = true) {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      begins
        ? `insert into tenant.record_type_placements (tenant_id, type_id, state)
           values ($1::uuid, $2::uuid, 'switching')`
        : `delete from tenant.record_type_placements where tenant_id = $1::uuid and type_id = $2::uuid`,
      [t.tenantId, typeId],
    );
    await c.query('commit');
  });
  if (begins) moving.add(typeId);
  else moving.delete(typeId);
}

async function written(text: string) {
  const { messageId } = await stageInbound(t.db, channel, testMessage({ from: unique('p'), text }));
  await ingestStaged(jobContext(t, messageId));
  const [row] = await rows<{ conversationId: string; leadId: string }>(
    t,
    `select m.conversation_id as "conversationId", i.lead_id as "leadId"
       from tenant.inbox_messages m
       join tenant.inbox_threads th
         on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = m.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
    [messageId],
  );
  if (!row) throw new Error('the message is not stored');
  return row;
}
/** The last attempt of the assessment of a lead. */
const assess = (leadId: string) => {
  const id = newId();
  return assessAsked({
    job: INBOX_LEADS_ASSESS_JOB,
    tenantId: t.tenantId,
    attempt: 3,
    lastAttempt: true,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: t.db,
    actor,
    event: {
      id,
      topic: `job.${INBOX_LEADS_ASSESS_JOB}`,
      payload: { leadId } as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_LEADS_ASSESS_JOB}:${id}`,
    commit: (change) => commitChange(t.db, change),
  } satisfies JobContext);
};
const outcomes = async (conversationId: string) =>
  (
    await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid order by created_at`,
      [conversationId],
    )
  ).map((row) => row.outcome);
const valuesOf = async (typeId: string, id: string) =>
  (await (await inboxRecords(t.tenantId)).store.get(typeId, id))?.values ?? {};

it('an assessment while the leads move: no model call for a lead that is moving, and no failed turn for one that begins to', async () => {
  const { conversationId, leadId } = await written('I need roof repair.');
  let begins = true;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      if (begins) await moves(lead.typeId);
      return callTools({
        name: 'record_lead_facts',
        input: {
          facts: [{ key: 'service', value: 'roof repair', confidence: 1, quote: 'roof repair' }],
        },
      });
    },
  });
  modelHooks.languageModel = model;
  // The runner answers `again` for this error, and no attempt is used.
  await expect(assess(leadId)).rejects.toThrow(RecordTypeMovingError);
  expect(model.doGenerateCalls).toHaveLength(1);
  expect(await outcomes(conversationId)).toEqual([]);
  await expect(assess(leadId)).rejects.toThrow(RecordTypeMovingError);
  expect(model.doGenerateCalls).toHaveLength(1);
  expect(await outcomes(conversationId)).toEqual([]);

  await moves(lead.typeId, false);
  begins = false;
  await assess(leadId);
  expect(await outcomes(conversationId)).toEqual(['assessed']);
  const values = await valuesOf(lead.typeId, leadId);
  expect(values[lead.fields.service as string]).toBe('roof repair');
});

it('a merge that meets a move goes on where it stood', async () => {
  const [keep, other] = [await written('Hello.'), await written('Hello again.')];
  await inChange(t.db, (tx) =>
    startMerge(tx, {
      keepId: keep.leadId,
      mergeId: other.leadId,
      decidedBy: newId(),
      strangersConfirmed: true,
    }),
  );
  const merge = () => mergeLeads(t.db, actor, keep.leadId, other.leadId);
  const { inbox_conversation } = t.bindings;
  for (const typeId of [inbox_conversation.typeId, lead.typeId]) {
    await moves(typeId);
    await expect(merge()).rejects.toThrow(RecordTypeMovingError);
    await moves(typeId, false);
  }
  expect(await merge()).toMatchObject({ state: 'merged' });
  const conversation = await valuesOf(inbox_conversation.typeId, other.conversationId);
  expect(conversation[inbox_conversation.fields.lead]).toBe(keep.leadId);
  const merged = await valuesOf(lead.typeId, other.leadId);
  expect(merged[lead.statusFieldId]).toBe(lead.values.merged);
  expect(merged[lead.fields.mergedInto]).toBe(keep.leadId);
});
