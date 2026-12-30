// KINB9, the reply time of the inbox's AI (autobuild/SPEC.md KINB9; TINB3S06): with a scripted model
// (`MockLanguageModelV4`), the time from a stored customer message to its queued AI reply, the
// debounce wait included, p95 at most 8 s; 0 missing, 0 answered twice.
//
// Each conversation's first run goes through the real event path: the message is staged, and
// `runJobsUntilIdle` runs the ingest, whose `inbox.message.stored` event runs `inbox.reply`, which
// answers `again` (the debounce). `runJobsUntilIdle` never waits for a delayed job, so the test
// moves `replyHooks.now` past the wait and runs the handler again with the same event
// (`jobContext`-style), as the queue would after `afterSeconds`. Reading per conversation: the
// wall time from before its message was stored to the end of its own first run (taken when that run
// of the registered `inbox.reply` returns; TINB3S10 review: the end of `runJobsUntilIdle` charged
// every conversation with the harness's one-at-a-time run of the later reply runs and of the
// `workflows.trigger` runs that follow), plus the seconds that run asked to wait, plus the second
// run's time to the queued reply (when a batch lasts longer than the wait, that run came due in the
// harness itself and is read there). The product asks for the rest of the wait only, so the time a
// message stood in the harness's queue is part of its wait and is not counted beside it.
//
// The harness runs one job after another. On a busy machine a message's first run can come after its
// wait is over; the product then answers in that run and never says `again`. The reading of such a
// conversation is the real time from before its message was stored to `queued_at` of its reply.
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
/**
 * Stored event id -> its first `inbox.reply` run: when it returned, the seconds it asked to wait
 * (null when it ended), the milliseconds its later runs in the harness took and asked to wait, and
 * whether any run of the event ended (`done`).
 */
const firstRuns = new Map<
  string,
  { at: number; wait: number | null; later: number; ended: boolean }
>();

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  const reply = jobByName(INBOX_REPLY_JOB);
  if (!reply) throw new Error(`${INBOX_REPLY_JOB} is not registered`);
  const handler = reply.handler;
  reply.handler = async (ctx) => {
    const began = Date.now();
    const result = await handler(ctx);
    if (ctx.event) {
      const again = result !== undefined && 'again' in result ? result.again : null;
      // Without seconds the queue would run it at once.
      const wait = again && (again.afterSeconds ?? 0);
      const first = firstRuns.get(ctx.event.id);
      if (!first) {
        firstRuns.set(ctx.event.id, { at: Date.now(), wait, later: 0, ended: wait === null });
      } else if (!first.ended) {
        first.later += Date.now() - began + (wait ?? 0) * 1000;
        first.ended = wait === null;
      }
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
    // With a month's quota in force, so the reading of it before each reply is in the time.
    get: async () =>
      ({
        limits: { aiRequests: 10_000, 'ai.tokens_month': 1_000_000_000, 'limits.enforce': 1 },
      }) as unknown as TenantState,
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

/** The context of `inbox.reply` for the stored event `event`, run directly (the queue's retry). */
function rerunContext(event: { id: string; payload: Json; created_at: Date }): JobContext {
  return {
    job: INBOX_REPLY_JOB,
    tenantId: t.tenantId,
    attempt: 2,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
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

/** What the database holds of the messages without a reply, for the failure's message. */
async function seen(messageIds: readonly string[]): Promise<string> {
  if (messageIds.length === 0) return 'replies missing or sent twice';
  const events = await rows<{ id: string; m: string }>(
    t,
    `select id::text as id, payload->>'messageId' as m from tenant.outbox
      where tenant_id = $1::uuid and topic = 'inbox.message.stored'`,
  );
  const messages = await rows(
    t,
    `select message_id::text as id, state, direction, created_at from tenant.inbox_messages
      where tenant_id = $1::uuid order by created_at`,
  );
  const due = await withConn('dispatch', 'tenant', (c) =>
    c.query(
      `select topic, run_at, tries, outbox_id::text as event from jobs.due
        where tenant_id = $1::uuid order by run_at limit 50`,
      [t.tenantId],
    ),
  );
  const conversations = messageIds.map((id) => {
    const event = events.find((e) => e.m === id)?.id;
    return { message: id, event, firstRun: event ? firstRuns.get(event) : undefined };
  });
  return `without a reply: ${JSON.stringify({ conversations, messages, due }, null, 1)}`;
}

describe(`KINB9 (${FULL ? '200' : '20'} conversations)`, () => {
  it('KINB9: stored to queued AI reply, debounce included: p95 at most 8 s, 0 missing, 0 double', async () => {
    const samples: number[] = [];
    let missing = 0;
    const lost: string[] = [];
    let double = 0;
    for (let start = 0; start < CONVERSATIONS; start += BATCH) {
      replyHooks.now = () => new Date();
      const staged: { messageId: string; stagedAt: number }[] = [];
      for (let n = start; n < Math.min(start + BATCH, CONVERSATIONS); n += 1) {
        const stagedAt = Date.now();
        const message = testMessage({ from: `kinb9-visitor-${n}`, text: `My roof leaks (${n}).` });
        const { messageId } = await stageInbound(t.db, channel, message);
        staged.push({ messageId, stagedAt });
      }
      // Main's record-event jobs (`workflows.trigger`, `formula.recompute`) run for every record
      // an inbound message writes, so a batch takes more passes than the harness's default 200
      // (docs/DECISIONS.md, "TINB3 merge of main (KINB9 passes)"); the workflow suites use 500.
      const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId], maxPasses: 500 });
      // Every first run of the reply job came by the event and waits for the debounce, or answers
      // when that is over (checked below); a delayed run that came due meanwhile answers too, or
      // finds its conversation answered.
      const replies = ran.filter((r) => r.job === INBOX_REPLY_JOB);
      expect(replies.filter((r) => r.outcome !== 'again' && r.outcome !== 'done')).toEqual([]);

      replyHooks.now = () => new Date(Date.now() + WAIT_SECONDS * 1000);
      for (const { messageId, stagedAt } of staged) {
        const [event] = await rows<{ id: string; payload: Json; created_at: Date }>(
          t,
          `select id, payload, created_at from tenant.outbox
            where tenant_id = $1::uuid and topic = 'inbox.message.stored'
              and payload->>'messageId' = $2`,
          [messageId],
        );
        const first = event ? firstRuns.get(event.id) : undefined;
        if (!event || first === undefined) {
          missing += 1;
          lost.push(messageId);
          continue;
        }
        const conversationId = (event.payload as { conversationId: string }).conversationId;
        const replied = () =>
          rows<{ state: string; queued_at: Date | null }>(
            t,
            `select state, queued_at from tenant.inbox_messages
              where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'`,
            [conversationId],
          );
        // Never before the customer had their time to write more.
        const waited = first.at - stagedAt + (first.wait ?? 0) * 1000;
        expect(waited, 'a reply before the wait was over').toBeGreaterThanOrEqual(
          WAIT_SECONDS * 1000,
        );
        // A run that ended left its reply: the run below must not make up for one that was lost.
        if (first.ended && (await replied()).length === 0) {
          missing += 1;
          lost.push(messageId);
          continue;
        }
        // The run that answers: this one, unless the delayed run came due in the harness and did.
        const answered = first.ended;
        const started = performance.now();
        expect(await runReply(rerunContext(event))).toBeUndefined();
        const turn = first.later + (answered ? 0 : performance.now() - started);
        const out = await replied();
        const queuedAt = out[0]?.queued_at;
        if (!queuedAt) {
          missing += 1;
          lost.push(messageId);
          continue;
        }
        if (out.length > 1) double += out.length - 1;
        samples.push(first.wait === null ? new Date(queuedAt).getTime() - stagedAt : waited + turn);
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
    expect({ missing, double }, await seen(lost)).toEqual({ missing: 0, double: 0 });
    expect(samples).toHaveLength(CONVERSATIONS);
    expect(p, 'KINB9 over its target').toBeLessThanOrEqual(KINB9_TARGET_MS);
  }, 900_000);
});
