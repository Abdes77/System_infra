// A merge that meets a lead write whose run died, in an account that is shut (F-TINB4-S09a-1): the sweep
// leaves that write until the account is open again, so the merge waits for as long. It must not write
// rows all that time, and must finish by itself afterwards. Through the real dispatcher, runner and
// sweep; the minutes pass by moving the times of the queue and of the two rows back.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import { dispatchOnce, jobByName, runJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../src/adapters/model.ts';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { registerInboxJobs } from '../../src/inbox/jobs.ts';
import { bindLeads, type LeadBinding, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { assessAsked, assessState } from '../../src/inbox/leads/job.ts';
import { INBOX_LEADS_ASSESS_JOB, INBOX_LEADS_MERGE_JOB } from '../../src/inbox/leads/match.ts';
import { PENDING_ASSESSMENT_SECONDS, startMerge } from '../../src/inbox/leads/merge.ts';
import { writeHooks } from '../../src/inbox/leads/write.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { INBOX_SWEEP_JOB, SWEEP_EVERY_SECONDS } from '../../src/inbox/sweep.ts';
import { callTools } from './ai/conversations.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  rows,
  testMessage,
} from './support.ts';

const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as LeadMap;
const actor = { userId: null, staffId: null, requestId: 'merge-shut-test' };
let t: InboxTenant;
let lead: LeadBinding;
let scratch: ScratchQueue;
const defaultRuntime = inboxModelHooks.runtime;
const defaultUsage = inboxModelHooks.writeUsage;

beforeAll(async () => {
  resetJobs();
  registerInboxJobs();
  scratch = await scratchQueue({ retryDelay: 0 });
  t = await inboxTenant('inshut');
  await grantFeatures(t.tenantId, ['inbox.ai.leads']);
  lead = await bindLeads(t.db, actor, t.schema, leadMap);
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as never };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () =>
      callTools({
        name: 'record_lead_facts',
        input: {
          facts: [{ key: 'service', value: 'roof repair', confidence: 1, quote: 'roof repair' }],
        },
      }),
  });
}, 120_000);
afterAll(async () => {
  writeHooks.afterStep = null;
  modelHooks.languageModel = null;
  inboxModelHooks.runtime = defaultRuntime;
  inboxModelHooks.writeUsage = defaultUsage;
  await scratch?.drop();
  resetJobs();
});

/** A person who wrote once, on a channel of their own; the message and its lead. */
async function person(): Promise<{ messageId: string; leadId: string }> {
  const channel = await addChannel(t, 'test');
  const { messageId } = await stageInbound(
    t.db,
    channel,
    testMessage({ text: 'I need roof repair.' }),
  );
  await ingestStaged(jobContext(t, messageId));
  const [row] = await rows<{ lead_id: string }>(
    t,
    `select i.lead_id from tenant.inbox_messages m
       join tenant.inbox_threads th on th.tenant_id = m.tenant_id and th.conversation_id = m.conversation_id
       join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
      where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
    [messageId],
  );
  return { messageId, leadId: row?.lead_id as string };
}

/** The real runner, until nothing of the tenant is ready; the merge runs among them. */
async function runReady(): Promise<string[]> {
  const ran: string[] = [];
  for (;;) {
    await dispatchOnce(scratch.queue, { tenantIds: [t.tenantId], workerIds: [] });
    const jobs = await scratch.queue.fetch('automation', {
      batchSize: 50,
      tenantIds: [t.tenantId],
    });
    if (jobs.length === 0) return ran;
    for (const job of jobs) {
      const outcome = await runJob(job, { queue: scratch.queue });
      const { job: name } = job.data as { job: string };
      if (name === INBOX_LEADS_MERGE_JOB) ran.push(outcome);
    }
  }
}
const sweep = () =>
  jobByName(INBOX_SWEEP_JOB)?.handler({
    ...jobContext(t, newId()),
    job: INBOX_SWEEP_JOB,
    event: undefined,
  } as never);

/** So much time passes: for the waiting jobs, the merge and the open lead write. */
async function pass(seconds: number): Promise<void> {
  await withConn('migrator', 'tenant', (c) =>
    c.query(
      `update ${scratch.schema}.job set start_after = start_after - make_interval(secs => $1)
        where state in ('created', 'retry')`,
      [seconds],
    ),
  );
  await inChange(t.db, async (tx) => {
    for (const table of ['inbox_merge_suggestions', 'inbox_lead_assessments']) {
      await tx.query(
        `update tenant.${table} set updated_at = updated_at - make_interval(secs => $2)
          where tenant_id = $1::uuid`,
        [tx.tenantId, seconds],
      );
    }
  });
}
/** Five minutes, a run of what is due every 30 seconds, and the sweep at their end. */
async function fiveMinutes(): Promise<string[]> {
  const ran: string[] = [];
  for (let at = 0; at < SWEEP_EVERY_SECONDS; at += PENDING_ASSESSMENT_SECONDS) {
    await pass(PENDING_ASSESSMENT_SECONDS);
    ran.push(...(await runReady()));
  }
  await sweep();
  ran.push(...(await runReady()));
  return ran;
}
/** The audit rows and events the merges, assessments and sweeps wrote so far. */
async function written(): Promise<{ audit: number; events: number }> {
  const [row] = await rows<{ audit: number; events: number }>(
    t,
    `select (select count(*)::int from tenant.audit_log
              where tenant_id = $1::uuid and action like 'inbox.%') as audit,
            (select count(*)::int from tenant.outbox
              where tenant_id = $1::uuid
                and (topic like 'inbox.%' or topic like 'job.inbox.%')) as events`,
    [],
  );
  return row as { audit: number; events: number };
}
const unpaidSince = (days: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       values ($1::uuid, now() - make_interval(days => $2::int))
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [t.tenantId, days],
    ),
  );

it('F-TINB4-S09a-1: a merge before a lead write left open in a shut account stops writing, and finishes once the account is open', async () => {
  const [keep, merge] = [await person(), await person()];
  // The assessment of the merged lead dies after it stored its write.
  writeHooks.afterStep = (step) => {
    if (step === 'stored') throw new Error('cut off');
  };
  const payload = { messageId: merge.messageId, direction: 'in' };
  await expect(
    assessAsked({
      ...jobContext(t, newId()),
      job: INBOX_LEADS_ASSESS_JOB,
      event: { id: newId(), topic: INBOX_MESSAGE_STORED, payload, createdAt: new Date() },
    }),
  ).rejects.toThrow('cut off');
  writeHooks.afterStep = null;

  await unpaidSince(40);
  expect(await assessState(t.tenantId)).toBe('shut');
  // The jobs of the two messages themselves are dropped for the account.
  await runReady();
  const { suggestionId } = await inChange(t.db, (tx) =>
    startMerge(tx, {
      keepId: keep.leadId,
      mergeId: merge.leadId,
      decidedBy: newId(),
      strangersConfirmed: true,
    }),
  );
  const state = async () =>
    (
      await rows<{ state: string; step: string | null }>(
        t,
        `select state, merge_cursor ->> 'step' as step from tenant.inbox_merge_suggestions
          where tenant_id = $1::uuid and id = $2::uuid`,
        [suggestionId],
      )
    )[0];

  // A write that has just begun may end any moment: the merge looks again.
  expect(await runReady()).toEqual(['again']);
  await fiveMinutes();
  expect(await state()).toEqual({ state: 'merging', step: '4' });
  // From then on nothing is run and nothing is written, by the merge or by the sweep.
  const before = await written();
  expect([...(await fiveMinutes()), ...(await fiveMinutes())]).toEqual([]);
  expect(await written()).toEqual(before);

  await unpaidSince(null);
  expect(await assessState(t.tenantId)).toBe('runs');
  // One sweep has the write ended, the next one resumes the merge.
  await fiveMinutes();
  await fiveMinutes();
  expect(await state()).toEqual({ state: 'merged', step: null });
  const { store } = await inboxRecords(t.tenantId);
  expect((await store.get(lead.typeId, merge.leadId))?.values).toMatchObject({
    [lead.fields.service as string]: 'roof repair',
    [lead.statusFieldId]: lead.values.merged,
    [lead.fields.mergedInto]: keep.leadId,
  });
}, 120_000);
