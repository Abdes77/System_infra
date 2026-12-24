// KINB9, the reply time of the inbox's AI (autobuild/SPEC.md KINB9; TINB3S06): with a scripted model
// (`MockLanguageModelV4`), the time from a stored customer message to its queued AI reply, the
// debounce wait included, p95 at most 8 s; 0 missing, 0 answered twice.
//
// Each conversation's first run goes through the real event path: the message is staged, and
// `runJobsUntilIdle` runs the ingest, whose `inbox.message.stored` event runs `inbox.reply`, which
// answers `again` (the debounce). `runJobsUntilIdle` never waits for a delayed job, so the test
// moves `replyHooks.now` past the wait and runs the handler again with the same event
// (`jobContext`-style), as the queue would after `afterSeconds`. Reading per conversation: the
// wall time from the stored message to its own first run's `again` (taken when that run of the
// registered `inbox.reply` returns; TINB3S10 review: the end of `runJobsUntilIdle` charged every
// conversation with the harness's one-at-a-time run of the later reply runs and of the
// `workflows.trigger` runs that follow), plus the second run's time to the queued reply, plus the
// wait seconds.
// The harness runs with `concurrent`, as one worker does (TVSP2S06d): one job after the other
// charged a conversation with runs of others that a worker does at the same time.
// `pnpm test` runs 20 conversations; `INBOX_KPI=1` runs 200 and fails over the target.
import { performance } from 'node:perf_hooks';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs, type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { INBOX_REPLY_JOB, replyHooks, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { type StageChannel, stageInbound } from '../../../src/inbox/stage.ts';
import { registerServerJobs } from '../../../src/index.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  removeKpiRows,
  rows,
  testMessage,
} from '../support.ts';
import { TEST_BUSINESS } from './fixtures.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
const modelHooksBefore = { ...inboxModelHooks };
afterAll(() => {
  configureJobs({});
  Object.assign(inboxModelHooks, modelHooksBefore);
});

const FULL = process.env.INBOX_KPI === '1';
const CONVERSATIONS = FULL ? 200 : 20;
/** Conversations staged before the job harness runs. */
const BATCH = 10;
/** The debounce (`conversation.replyWaitSeconds`, the default). */
const WAIT_SECONDS = 5;
export const KINB9_TARGET_MS = 8_000;

function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}

let t: InboxTenant;
let channel: StageChannel;
/** Stored event id -> wall time its first `inbox.reply` run returned `again` (the debounce). */
const firstAgainAt = new Map<string, number>();
/** Stored event id -> time of the queue's own run after the wait, when it came first. */
const queueTurn = new Map<string, number>();

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  const reply = jobByName(INBOX_REPLY_JOB);
  if (!reply) throw new Error(`${INBOX_REPLY_JOB} is not registered`);
  const handler = reply.handler;
  reply.handler = async (ctx) => {
    const started = performance.now();
    const result = await handler(ctx);
    const again = result && 'again' in result;
    if (ctx.event && !firstAgainAt.has(ctx.event.id)) {
      if (again) firstAgainAt.set(ctx.event.id, Date.now());
    } else if (ctx.event && !again && !queueTurn.has(ctx.event.id)) {
      queueTurn.set(ctx.event.id, performance.now() - started);
    }
    return result;
  };
  t = await inboxTenant('kinb9');
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.test', 'inbox.ai.reply']);
  const ai = {
    enabled: true,
    business: TEST_BUSINESS,
    hours: { afterHoursMode: 'normal' },
    conversation: { replyWaitSeconds: WAIT_SECONDS },
  };
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    ),
  );
  channel = await addChannel(t, 'test');
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channel.id],
    ),
  );
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = {
    get: async () => ({ limits: { aiRequests: 10_000 } }) as unknown as TenantState,
  };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'Thanks, we will call you back today about the roof.' }],
      finishReason: { unified: 'stop', raw: 'end_turn' },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 5, text: 5, reasoning: 0 },
      },
      warnings: [],
    }),
  });
  // No message's cost, so it runs here and not beside the first batch: what creating the tenant
  // left to do (index fill, reconciling fields and formulas), and the start of this process (code
  // not yet compiled, connections not yet open), which a worker has behind it. Two conversations
  // of their own, one per place of the tenant in `interactive`, take the whole path once; the
  // batches measured below are as many and as large as ever.
  const warm: string[] = [];
  for (let n = 0; n < 2; n += 1) {
    const message = testMessage({ from: `kinb9-first-${n}`, text: `My roof leaks (${n}).` });
    warm.push((await stageInbound(t.db, channel, message)).messageId);
  }
  await runJobsUntilIdle({ tenantIds: [t.tenantId], concurrent: true });
  replyHooks.now = () => new Date(Date.now() + WAIT_SECONDS * 1000);
  for (const messageId of warm) {
    const event = await storedEvent(messageId);
    if (!event) throw new Error('a message of the setup was not stored');
    await runReply(rerunContext(event));
  }
}, 120_000);

afterAll(async () => {
  modelHooks.languageModel = null;
  replyHooks.now = () => new Date();
  inboxModelHooks.writeUsage = async () => {};
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
  });
  resetJobs();
  if (FULL) expect(await removeKpiRows([t.tenantId])).toBe(0);
}, 120_000);

/** The event `inbox.message.stored` of a staged message. */
async function storedEvent(messageId: string) {
  const [event] = await rows<{ id: string; payload: Json; created_at: Date }>(
    t,
    `select id, payload, created_at from tenant.outbox
      where tenant_id = $1::uuid and topic = 'inbox.message.stored'
        and payload->>'messageId' = $2`,
    [messageId],
  );
  return event;
}

/** The context of `inbox.reply` for the stored event `event`, run directly (the queue's retry). */
function rerunContext(event: { id: string; payload: Json; created_at: Date }): JobContext {
  return {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 2,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    event: {
      id: event.id,
      topic: 'inbox.message.stored',
      payload: event.payload,
      createdAt: new Date(event.created_at),
    },
    idempotencyKey: `${INBOX_REPLY_JOB}:${event.id}`,
    commit: (change) => commitChange(t.db, change),
  };
}

describe(`KINB9 (${FULL ? '200' : '20'} conversations)`, () => {
  it('KINB9: stored to queued AI reply, debounce included: p95 at most 8 s, 0 missing, 0 double', async () => {
    const samples: number[] = [];
    let missing = 0;
    let double = 0;
    for (let start = 0; start < CONVERSATIONS; start += BATCH) {
      replyHooks.now = () => new Date();
      const staged: string[] = [];
      for (let n = start; n < Math.min(start + BATCH, CONVERSATIONS); n += 1) {
        const message = testMessage({ from: `kinb9-visitor-${n}`, text: `My roof leaks (${n}).` });
        staged.push((await stageInbound(t.db, channel, message)).messageId);
      }
      // Main's record-event jobs (`workflows.trigger`, `formula.recompute`) run for every record
      // an inbound message writes, so a batch takes more passes than the harness's default 200
      // (docs/DECISIONS.md, "TINB3 merge of main (KINB9 passes)"); the workflow suites use 500.
      const ran = await runJobsUntilIdle({
        tenantIds: [t.tenantId],
        maxPasses: 500,
        concurrent: true,
      });
      // Every first run of the reply job came by the event and waits for the debounce; a delayed
      // run of an earlier batch that came due meanwhile finds its conversation answered.
      const replies = ran.filter((r) => r.job === INBOX_REPLY_JOB);
      expect(replies.filter((r) => r.outcome === 'again')).toHaveLength(staged.length);
      expect(replies.filter((r) => r.outcome !== 'again' && r.outcome !== 'done')).toEqual([]);

      replyHooks.now = () => new Date(Date.now() + WAIT_SECONDS * 1000);
      for (const messageId of staged) {
        const event = await storedEvent(messageId);
        const firstRunDone = event ? firstAgainAt.get(event.id) : undefined;
        if (!event || firstRunDone === undefined) {
          missing += 1;
          continue;
        }
        const started = performance.now();
        expect(await runReply(rerunContext(event))).toBeUndefined();
        // On a slow machine a batch takes longer than the wait, and the queue's delayed run has
        // answered already: the run above found nothing to do, and that run's time counts.
        const turn = queueTurn.get(event.id) ?? performance.now() - started;
        const conversationId = (event.payload as { conversationId: string }).conversationId;
        const out = await rows<{ state: string; queued_at: Date | null }>(
          t,
          `select state, queued_at from tenant.inbox_messages
            where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
          [conversationId],
        );
        if (out.length === 0 || out[0]?.queued_at === null) {
          missing += 1;
          continue;
        }
        if (out.length > 1) double += out.length - 1;
        const toFirstRun = firstRunDone - new Date(event.created_at).getTime();
        samples.push(toFirstRun + turn + WAIT_SECONDS * 1000);
      }
    }
    // A second pass of every delayed run would change nothing: no conversation has two turns.
    const [turns] = await rows<{ n: number; conversations: number }>(
      t,
      `select count(*)::int as n, count(distinct conversation_id)::int as conversations
         from tenant.inbox_ai_turns where tenant_id = $1::uuid`,
    );
    double += Number(turns?.n ?? 0) - Number(turns?.conversations ?? 0);
    const p = p95(samples);
    console.log(
      `KINB9 p95 ${p.toFixed(0)} ms (${CONVERSATIONS} conversations; missing ${missing}, double ${double})`,
    );
    expect({ missing, double }).toEqual({ missing: 0, double: 0 });
    expect(samples).toHaveLength(CONVERSATIONS);
    expect(p, 'KINB9 over its target').toBeLessThanOrEqual(KINB9_TARGET_MS);
  }, 900_000);
});
