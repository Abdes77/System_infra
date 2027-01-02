// AI use billed beyond the month's allowance, through the assistant's door (`middleware/gate.ts`,
// `billing/beyond.ts`; T06D plan 10): the gate both doors share hands the quota the same question,
// so a tenant whose use is billed passes at its allowance and any other is refused, in the
// assistant as over HTTP. Of the procedures that grow `ai.tokens_month` the assistant offers
// `inbox.leads.assessNow` only, so the door is asked with each of them (`callAsUser`), behind
// handlers that only say that they were reached. The state and the subscription are real rows.
import { QUOTA_SITES } from '@erp/api-contract';
import type { UsageNow } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { ORPCError } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callAsUser, contractProcedures, GateRefusedError } from '../../src/assistant/run.ts';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import { subscribe } from '../billing/subscribed.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { contextOf, overHttp, REACHED, stubRouter } from './support.ts';

const KEY = 'ai.tokens_month';
const ALLOWANCE = 500;
const PATHS = QUOTA_SITES[KEY];
const INPUTS: Record<(typeof PATHS)[number], unknown> = {
  'ai.ask': { messages: [{ role: 'user', content: 'Hello' }] },
  'ai.converse': { conversationId: null, messageId: newId(), text: 'Hello' },
  'inbox.leads.assessNow': { leadId: newId() },
  'aiBuilder.propose': { description: 'Add a field', focus: 'any', draftRev: 0 },
  'assistant.send': {
    conversationId: null,
    turnId: newId(),
    text: 'Hello',
  },
  'assistant.continue': { turnId: newId() },
};
const REFUSED = { code: 'QUOTA_EXCEEDED', data: { key: KEY, used: ALLOWANCE, limit: ALLOWANCE } };

const router = stubRouter();
let kept: QuotaUsageCache;
/** Two workspaces at their allowance, both with overage; only one has a subscription to bill. */
let paying: Workspace;
let unpaid: Workspace;

const limits = (more: Record<string, number> = {}) => ({
  [KEY]: ALLOWANCE,
  'ai.overage': 1,
  'limits.enforce': 1,
  ...more,
});
async function setLimits(ws: Workspace, value: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      [ws.tenantId, JSON.stringify(value)],
    ),
  );
}

/** What the assistant's door says for the user of `ctx`: reached, or the refusal of the gate. */
async function door(ctx: TenantContext, path: (typeof PATHS)[number]) {
  const meta = contractProcedures().get(path)?.meta;
  if (!meta) throw new Error(`${path} is not in the contract`);
  try {
    await callAsUser(ctx, path, meta, INPUTS[path], { router });
  } catch (error) {
    if (error instanceof GateRefusedError) return error.refusal;
    if (error instanceof ORPCError) return error.code;
    throw error;
  }
  throw new Error('the handler of the stand-in router always throws');
}

beforeAll(async () => {
  [paying, unpaid] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  for (const ws of [paying, unpaid]) {
    await grant(ws.tenantId, {
      'ai.chat': true,
      'ai.history': true,
      'ai.builder': true,
      'assistant.core': true,
      'inbox.core': true,
      'inbox.ai.leads': true,
    });
    await setLimits(ws, limits());
  }
  await subscribe(paying.tenantId);
  const latestDay = new Date().toISOString().slice(0, 10);
  const row: UsageNow = { metric: 'ai_tokens', latest: ALLOWANCE, latestDay, monthSum: ALLOWANCE };
  const ours = new Set([paying.tenantId, unpaid.tenantId]);
  kept = setQuotaUsage(quotaUsageCache({ read: async (id) => (ours.has(id) ? [row] : []) }));
}, 120_000);
afterAll(() => {
  setQuotaUsage(kept);
});

describe('at the allowance of ai.tokens_month', () => {
  it.each(PATHS)('%s of a tenant whose use beyond is billed passes both doors', async (path) => {
    const session = paying.members.admin.session;
    const ctx = await contextOf(session, paying.host);
    expect(ctx.runtime.billing.state).toBe('active');
    expect(await door(ctx, path)).toBe(REACHED);
    const sent = await overHttp(testApp({ router }), session, paying.host, path, INPUTS[path]);
    expect(sent).toMatchObject({ ok: false, code: REACHED });
  });

  it.each(PATHS)('%s of a tenant with nothing to bill it on is refused by both', async (path) => {
    const session = unpaid.members.admin.session;
    const ctx = await contextOf(session, unpaid.host);
    expect(await door(ctx, path)).toEqual(REFUSED);
    const sent = await overHttp(testApp({ router }), session, unpaid.host, path, INPUTS[path]);
    expect(sent).toEqual({ ok: false, code: REFUSED.code, issues: REFUSED.data });
  });

  it('without overage the paying tenant is refused too', async () => {
    const session = paying.members.admin.session;
    await setLimits(paying, limits({ 'ai.overage': 0 }));
    try {
      expect(await door(await contextOf(session, paying.host), 'ai.ask')).toEqual(REFUSED);
    } finally {
      await setLimits(paying, limits());
    }
  });
});
