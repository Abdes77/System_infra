// `limits.status`: how close the workspace is to each fair-use limit (docs/design/part-06.md 4.2).
// It reads the request buckets of the tenant and of the caller (`peek`: nothing is charged), the
// tenant's database places in use, the usage of each defined quota, for the two ceilings of the
// portal (`portal.users`, `portal.links`) the tenant's own rows, and whether use above
// `ai.tokens_month` is billed instead of refused (`billedBeyond`). Nothing of another tenant or
// user is read. `mode` is `enforce` also for a workspace whose amounts alone refuse
// (`limits.enforce_quotas`): it is told of them as in that mode.

import { FAIR_USE, fairUseOf } from '@erp/config';
import { tenantWorkInUse } from '@erp/db';
import { API_CALLS_MONTH } from '../api-keys/usage.ts';
import { billedBeyondOf } from '../billing/beyond.ts';
import {
  AI_TOKENS_MONTH,
  amountsHold,
  definedQuotas,
  EXACT_RECORDS_MAX,
  quotaLimit,
  RECORDS_COUNT,
  usageNow,
  usedOf,
} from '../limits/quota.ts';
import { rateKey, rateStore } from '../limits/rate.ts';
import { liveRecordsOf } from '../limits/record-count.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { countLiveLinks } from './portal-links.ts';
import { countPortalUsers } from './portal-users.ts';

// Beside the members: their seats stand on this page too.
registerShellEntries({
  key: 'usage',
  place: 'settings',
  labelKey: 'billing:links.usage',
  icon: 'gauge',
  opens: { route: '/settings/usage' },
  feature: 'core',
  right: 'manageMembers',
  order: 25,
});

/**
 * The records the page shows: where a small limit holds, those of the moment, as it is judged
 * (`quotaRefusal`); a workspace with more than its limit, and every other, sees the last measure.
 */
async function recordsNow(
  tenantId: string,
  limits: Readonly<Record<string, number>>,
  measured: number,
): Promise<number> {
  const limit = quotaLimit(limits, RECORDS_COUNT.key);
  if (limit === null || limit > EXACT_RECORDS_MAX || !amountsHold(limits)) return measured;
  const now = await liveRecordsOf(tenantId)(limit + 1);
  return now <= limit ? now : Math.max(now, measured);
}

export const limits = {
  status: impl.limits.status.handler(async ({ context }) => {
    const t = tenantContext(context);
    const fair = fairUseOf(t.limits);
    const store = t.rateStore ?? rateStore();
    const tenantBucket = await store.peek(rateKey(t.tenant.id), fair.rateTenant);
    const userBucket = await store.peek(
      rateKey(t.tenant.id, { kind: 'user', id: t.user.id }),
      fair.rateUser,
    );
    const items: {
      key: string;
      used: number | null;
      limit: number | null;
      period: 'minute' | 'now' | 'month';
      billedBeyond: boolean;
    }[] = [
      {
        key: 'rate.tenant',
        used: tenantBucket.limit - tenantBucket.remaining,
        limit: tenantBucket.limit,
        period: 'minute',
        billedBeyond: false,
      },
      {
        key: 'rate.user',
        used: userBucket.limit - userBucket.remaining,
        limit: userBucket.limit,
        period: 'minute',
        billedBeyond: false,
      },
      {
        key: 'db.concurrent',
        used: tenantWorkInUse(t.tenant.id),
        limit: fair.dbConcurrent,
        period: 'now',
        billedBeyond: false,
      },
    ];
    const usage = await usageNow(t.tenant.id);
    const holds = amountsHold(t.limits);
    const records = await recordsNow(t.tenant.id, t.limits, usedOf(usage, RECORDS_COUNT));
    const aiBilled = await billedBeyondOf({
      tenantId: t.tenant.id,
      limits: t.limits,
      billing: t.runtime.billing,
    });
    for (const quota of definedQuotas()) {
      // A workspace without API keys has no such limit.
      if (quota.key === API_CALLS_MONTH.key && !t.features.includes('api.keys')) continue;
      items.push({
        key: quota.key,
        used: quota.key === RECORDS_COUNT.key ? records : usedOf(usage, quota),
        limit: quotaLimit(t.limits, quota.key),
        period: quota.period,
        billedBeyond: quota.key === AI_TOKENS_MONTH.key && aiBilled,
      });
    }
    items.push(
      {
        key: FAIR_USE.portalUsers.key,
        used: await t.db.read(countPortalUsers),
        limit: fair.portalUsers,
        period: 'now',
        billedBeyond: false,
      },
      {
        key: FAIR_USE.portalLinks.key,
        used: await t.db.read(countLiveLinks),
        limit: fair.portalLinks,
        period: 'now',
        billedBeyond: false,
      },
    );
    return { mode: holds ? 'enforce' : 'observe', items };
  }),
};
