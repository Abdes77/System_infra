// T13DS06, attack case 8 of T13D (docs/design/part-13.md 2.26, 5.2): the job
// `ai.conversations.expire`, run through `conversationsExpireRun` with its clock `now`, deletes
// the conversations of its tenant whose `expires_at` is past, with their messages, and nothing
// else.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { jobByName, registeredSchedules } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AI_CONVERSATIONS_EXPIRE_JOB,
  conversationsExpireRun,
  registerAiConversationsExpireJob,
} from '../../src/jobs/ai-conversations-expire.ts';
import { seedTenant } from '../../src/testing.ts';
import { rows, runContext, write } from './expire-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const NOW = new Date('2026-06-01T12:00:00Z');
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

let tenantId: string;
/** Another tenant with an expired conversation, never touched by `tenantId`'s runs. */
let otherId: string;

/** A conversation with a question and its answer, expiring `ms` after `NOW`; its id. */
async function conversation(tenant: string, ms: number): Promise<string> {
  const id = newId();
  await write(tenant, async (tx) => {
    await tx.query(
      `insert into tenant.ai_conversations
         (tenant_id, id, user_id, title, access_digest, message_count, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, 'A secret title', repeat('0', 64), 2,
               $4::timestamptz)`,
      [tx.tenantId, id, newId(), at(ms)],
    );
    await tx.query(
      `insert into tenant.ai_messages (tenant_id, conversation_id, seq, id, role, parts)
       values ($1::uuid, $2::uuid, 1, $3::uuid, 'user', '[]'::jsonb),
              ($1::uuid, $2::uuid, 2, $4::uuid, 'assistant', '[]'::jsonb)`,
      [tx.tenantId, id, newId(), newId()],
    );
  });
  return id;
}

/** The ids of the tenant's conversations, and of the conversations its messages belong to. */
async function stored(tenant: string) {
  const conversations = await rows<{ id: string }>(
    tenant,
    'select id::text as id from tenant.ai_conversations where tenant_id = $1::uuid',
  );
  const messages = await rows<{ id: string }>(
    tenant,
    `select conversation_id::text as id from tenant.ai_messages where tenant_id = $1::uuid`,
  );
  return {
    conversations: conversations.map((r) => r.id).sort(),
    messages: messages.map((r) => r.id).sort(),
  };
}

const audits = () =>
  rows<{ detail: unknown; actor_user_id: string | null }>(
    tenantId,
    `select detail, actor_user_id from tenant.audit_log
      where tenant_id = $1::uuid and action = 'ai.conversations_expire'`,
  );

const run = () => conversationsExpireRun(runContext(tenantId), { now: NOW });

beforeAll(async () => {
  const subdomain = `x13d${newId().replaceAll('-', '').slice(-10)}`;
  const seeded = await seedTenant({
    subdomain,
    plan: 'standard',
    users: [`owner.${subdomain}@example.test`],
  });
  tenantId = seeded.tenantId;
  otherId = (await createTestTenant()).tenantId;
}, 60_000);

describe('ai.conversations.expire', () => {
  it('deletes only the expired conversations of its tenant, with their messages, and audits the count', async () => {
    const old = await conversation(tenantId, -30 * 86_400_000);
    const justExpired = await conversation(tenantId, -1000);
    const due = await conversation(tenantId, 0);
    const later = await conversation(tenantId, 86_400_000);
    const theirs = await conversation(otherId, -30 * 86_400_000);

    expect(await run()).toBeUndefined();

    const kept = [due, later].sort();
    expect(await stored(tenantId)).toEqual({
      conversations: kept,
      messages: [...kept, ...kept].sort(),
    });
    expect(await stored(otherId)).toEqual({ conversations: [theirs], messages: [theirs, theirs] });
    expect(await audits()).toEqual([{ detail: { count: 2 }, actor_user_id: null }]);
    const events = await rows<{ payload: unknown }>(
      tenantId,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'ai.conversations_expired'`,
    );
    // The count only: no id of a user, no text.
    expect(events).toEqual([{ payload: { count: 2 } }]);
    expect(JSON.stringify([old, justExpired, await audits(), events])).not.toContain('secret');
  }, 30_000);

  it('passes over a conversation another transaction holds (a question being added)', async () => {
    const held = await conversation(tenantId, -1000);
    await withConn('client', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await c.query(
          `select 1 from tenant.ai_conversations
            where tenant_id = $1::uuid and id = $2::uuid for update`,
          [tenantId, held],
        );
        expect(await run()).toBeUndefined();
      } finally {
        await c.query('rollback');
      }
    });
    expect((await stored(tenantId)).conversations).toContain(held);
    expect(await run()).toBeUndefined();
    expect((await stored(tenantId)).conversations).not.toContain(held);
  }, 30_000);

  it('writes nothing when no conversation has expired', async () => {
    const before = await audits();
    const was = await stored(tenantId);
    expect(await run()).toBeUndefined();
    expect(await audits()).toEqual(before);
    expect(await stored(tenantId)).toEqual(was);
  }, 30_000);

  it('runs once a day per tenant, on the bulk queue, for every tenant (feature core)', () => {
    registerAiConversationsExpireJob();
    expect(jobByName(AI_CONVERSATIONS_EXPIRE_JOB)).toMatchObject({
      queue: 'bulk',
      feature: 'core',
    });
    expect(registeredSchedules().find((s) => s.name === AI_CONVERSATIONS_EXPIRE_JOB)).toMatchObject(
      { everySeconds: 86400, job: { name: AI_CONVERSATIONS_EXPIRE_JOB } },
    );
  });
});
