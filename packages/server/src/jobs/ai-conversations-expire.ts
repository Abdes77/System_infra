// The job `ai.conversations.expire` (docs/design/part-13.md 2.26, 4.3): a schedule runs it daily
// per tenant, and one run deletes at most 500 conversations past their `expires_at` (last message
// plus `ai.conversationDays`) with their messages (`expireConversations`). A full batch returns
// `again`, so the next run goes on until none is left. Its feature is `core`, not `ai.history`: a
// schedule queues a job only for tenants that have the feature, and the conversations of a tenant
// that lost `ai.history` must still expire.
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { EXPIRE_BATCH, expireConversations } from '../ai/conversations.ts';

export const AI_CONVERSATIONS_EXPIRE_JOB = 'ai.conversations.expire';

/**
 * One run of `ai.conversations.expire` at `now` (default: the current time; the tests' clock): one
 * batch, `again` when it was full.
 */
export async function conversationsExpireRun(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const count = await expireConversations(ctx, options.now ?? new Date());
  return count >= EXPIRE_BATCH ? { again: { afterSeconds: 1 } } : undefined;
}

/** Defines `ai.conversations.expire` and its daily schedule, unless this process knows it already. */
export function registerAiConversationsExpireJob(): void {
  if (jobByName(AI_CONVERSATIONS_EXPIRE_JOB)) return;
  const job = defineJob({
    name: AI_CONVERSATIONS_EXPIRE_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => conversationsExpireRun(ctx),
  });
  defineSchedule({ name: AI_CONVERSATIONS_EXPIRE_JOB, job, everySeconds: 86400 });
}
