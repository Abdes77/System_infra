// The mail that proves who a lead is, stored between the moment an assessment looked at whose words
// count and the moment it claimed its run (TINB4S09 review): that run gives up what it read, and the
// mail's own event must still be answered by a run, not count as answered by the one that gave up.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { bindLeads } from '../../../src/inbox/leads/binding.ts';
import { assessAsked } from '../../../src/inbox/leads/job.ts';
import { INBOX_LEADS_ASSESS_JOB } from '../../../src/inbox/leads/match.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { callTools } from '../ai/conversations.ts';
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
} from '../support.ts';

/** Called once, after the next run read whose words count and before it claims. */
const between = vi.hoisted(() => ({ run: null as (() => Promise<void>) | null }));
vi.mock('../../../src/inbox/lead-scope.ts', async (original) => {
  const real = await original<typeof import('../../../src/inbox/lead-scope.ts')>();
  return {
    ...real,
    leadScope: async (...args: Parameters<typeof real.leadScope>) => {
      const scope = await real.leadScope(...args);
      const run = between.run;
      between.run = null;
      await run?.();
      return scope;
    },
  };
});

const system = { userId: null, staffId: null, requestId: 'late-proof-test' };
const runtime = inboxModelHooks.runtime;
const writeUsage = inboxModelHooks.writeUsage;
let t: InboxTenant;
let box: StageChannel;

beforeAll(async () => {
  t = await inboxTenant('inlate');
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.email', 'inbox.ai.leads']);
  const map = JSON.parse(readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'));
  await bindLeads(t.db, system, t.schema, map);
  box = await addChannel(t, 'email');
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
}, 60_000);

afterAll(() => {
  modelHooks.languageModel = null;
  inboxModelHooks.runtime = runtime;
  inboxModelHooks.writeUsage = writeUsage;
});

/** Takes in a mail of `from`; the id of the message. */
async function mail(from: string, text: string, senderProven: boolean): Promise<string> {
  const message = {
    ...testMessage({ from, email: from, text }),
    channel: 'email',
    metadata: { senderProven },
  } as NormalizedInbound;
  const { messageId } = await stageInbound(t.db, box, message);
  await ingestStaged(jobContext(t, messageId), { schemaOf: async () => t.schema });
  return messageId;
}

/** The run of the event that the message `messageId` is stored, written now. */
function eventOf(messageId: string): JobContext {
  const id = newId();
  return {
    ...jobContext(t, messageId),
    job: INBOX_LEADS_ASSESS_JOB,
    event: {
      id,
      topic: INBOX_MESSAGE_STORED,
      payload: { messageId, direction: 'in' },
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_LEADS_ASSESS_JOB}:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const outcomes = async () =>
  (
    await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and task = 'inbox.leads' order by created_at`,
    )
  ).map((row) => row.outcome);

it('answers the event of a mail that proved the sender just before the claim', async () => {
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => callTools({ name: 'record_lead_facts', input: { facts: [] } }),
  });
  const from = `${unique('vera')}@home.test`;
  const first = eventOf(await mail(from, 'I need a new roof.', false));
  let proven: JobContext | null = null;
  between.run = async () => {
    proven = eventOf(await mail(from, 'It is me: the roof at 12 Main St.', true));
    // The event is older than the claim by whole milliseconds.
    await new Promise((done) => setTimeout(done, 20));
  };
  expect(await assessAsked(first)).toBeUndefined();
  expect(await outcomes()).toEqual(['failed']);

  // The mail's own event waits for its minute, then assesses the lead from the proven words.
  const event = proven as unknown as JobContext;
  expect(await assessAsked(event)).toMatchObject({ again: {} });
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_lead_assessments set last_run_at = last_run_at - interval '2 minutes'
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  expect(await assessAsked(event)).toBeUndefined();
  expect(await outcomes()).toEqual(['failed', 'assessed']);
});
