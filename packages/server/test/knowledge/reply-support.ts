// Test support (TWS5S13): a tenant whose inbox answers with the AI from the knowledge base, and one
// whole reply turn in it: a customer's message is stored and the job `inbox.reply` runs on it, as
// in `../inbox/ai/knowledge.test.ts`. The caller puts its scripted model into
// `modelHooks.languageModel`.
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { replyHooks } from '../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../src/inbox/ai/reply/job.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../src/inbox/ingest.ts';
import { type StageChannel, stageInbound } from '../../src/inbox/stage.ts';
import type { TenantState } from '../../src/middleware/tenant-state.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  rows,
  testMessage,
} from '../inbox/support.ts';
import { type SeedFact, seedFacts } from './support.ts';

export interface ReplyTenant extends InboxTenant {
  channel: StageChannel;
}

/** An inbox tenant with `knowledge.core`, these facts, and a channel whose AI writes drafts. */
export async function replyTenant(prefix: string, facts: readonly SeedFact[]) {
  const t = await inboxTenant(prefix);
  await grantFeatures(t.tenantId, ['inbox.ai.reply', 'knowledge.core']);
  const channel = await addChannel(t, 'test');
  const ai = {
    enabled: true,
    business: { name: 'Summit', description: 'A company in Boise.', timeZone: 'America/Boise' },
    hours: { afterHoursMode: 'normal' },
  };
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set ai = excluded.ai`,
      [tx.tenantId, JSON.stringify(ai)],
    );
    await tx.query(
      `update tenant.inbox_channels set ai_mode = 'draft'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channel.id],
    );
  });
  await seedFacts(t, facts);
  return { ...t, channel };
}

/** One customer message from a new sender and the reply turn on it; what the turn came to. */
export async function replyTurn(t: ReplyTenant, text: string): Promise<string | undefined> {
  const before = { ...inboxModelHooks };
  const now = replyHooks.now;
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
  // Past the debounce.
  replyHooks.now = () => new Date(Date.now() + 6_000);
  try {
    const { messageId } = await stageInbound(t.db, t.channel, testMessage({ text }));
    await ingestStaged(jobContext(t, messageId));
    const conversationId = (await messageRow(t, messageId))?.conversation_id as string;
    const eventId = newId();
    await runReply({
      job: INBOX_REPLY_JOB,
      tenantId: t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: t.db,
      actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
      event: {
        id: eventId,
        topic: INBOX_MESSAGE_STORED,
        payload: {
          conversationId,
          messageId: newId(),
          direction: 'in',
          author: 'customer',
        } as Json,
        createdAt: new Date(),
      },
      idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
      commit: (change) => commitChange(t.db, change),
    });
    const [row] = await rows<{ outcome: string }>(
      t,
      `select outcome from tenant.inbox_ai_turns
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [conversationId],
    );
    return row?.outcome;
  } finally {
    Object.assign(inboxModelHooks, before);
    replyHooks.now = now;
  }
}

/** Removes the tenant's jobs that nobody will run (a file's `afterAll`). */
export async function dropReplyJobs(tenantId: string): Promise<void> {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [tenantId]);
  });
}
