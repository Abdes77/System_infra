// T13DS06: more expired conversations than one batch of `ai.conversations.expire` takes two runs
// (docs/design/part-13.md 2.26, batches of 500). Outside `pnpm verify`; run it with
// `ERP_SLOW_TESTS=1 pnpm test packages/server/test/ai/expire.slow.test.ts`.
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { EXPIRE_BATCH } from '../../src/ai/conversations.ts';
import { conversationsExpireRun } from '../../src/jobs/ai-conversations-expire.ts';
import { rows, runContext, write } from './expire-support.ts';

describe('ai.conversations.expire in batches', () => {
  it('deletes 501 expired conversations in two runs; the first asks to run again', async () => {
    const { tenantId } = await createTestTenant();
    const ids = Array.from({ length: 501 }, () => newId());
    await write(tenantId, (tx) =>
      tx.query(
        `insert into tenant.ai_conversations
           (tenant_id, id, user_id, access_digest, expires_at)
         select $1::uuid, i, $2::uuid, repeat('0', 64), '2020-01-01T00:00:00Z'::timestamptz
           from unnest($3::uuid[]) as i`,
        [tx.tenantId, newId(), ids],
      ),
    );
    const left = async () => {
      const [row] = await rows<{ n: number }>(
        tenantId,
        'select count(*)::int as n from tenant.ai_conversations where tenant_id = $1::uuid',
      );
      return row?.n;
    };

    expect(EXPIRE_BATCH).toBe(500);
    expect(await conversationsExpireRun(runContext(tenantId))).toEqual({
      again: { afterSeconds: 1 },
    });
    expect(await left()).toBe(1);
    expect(await conversationsExpireRun(runContext(tenantId))).toBeUndefined();
    expect(await left()).toBe(0);
    const audits = await rows<{ count: number }>(
      tenantId,
      `select (detail->>'count')::int as count from tenant.audit_log
        where tenant_id = $1::uuid and action = 'ai.conversations_expire'
        order by 1`,
    );
    expect(audits.map((a) => a.count)).toEqual([1, 500]);
  }, 60_000);
});
