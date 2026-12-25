// `limits.status`: how close the workspace is to each fair-use limit (docs/design/part-06.md 4.2).
// It reads the request buckets of the tenant and of the caller (`peek`: nothing is charged), the
// tenant's database places in use, the usage of each defined quota and, for the two ceilings of the
// portal (`portal.users`, `portal.links`), the tenant's own rows. Nothing of another tenant or user
// is read.

import { FAIR_USE, fairUseOf } from '@erp/config';
import { tenantWorkInUse } from '@erp/db';
import { API_CALLS_MONTH } from '../api-keys/usage.ts';
import { limitsMode } from '../limits/mode.ts';
import { definedQuotas, quotaLimit, usageNow, usedOf } from '../limits/quota.ts';
import { rateKey, rateStore } from '../limits/rate.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { countLiveLinks } from './portal-links.ts';
import { countPortalUsers } from './portal-users.ts';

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
    }[] = [
      {
        key: 'rate.tenant',
        used: tenantBucket.limit - tenantBucket.remaining,
        limit: tenantBucket.limit,
        period: 'minute',
      },
      {
        key: 'rate.user',
        used: userBucket.limit - userBucket.remaining,
        limit: userBucket.limit,
        period: 'minute',
      },
      {
        key: 'db.concurrent',
        used: tenantWorkInUse(t.tenant.id),
        limit: fair.dbConcurrent,
        period: 'now',
      },
    ];
    const usage = await usageNow(t.tenant.id);
    for (const quota of definedQuotas()) {
      // A workspace without API keys has no such limit.
      if (quota.key === API_CALLS_MONTH.key && !t.features.includes('api.keys')) continue;
      items.push({
        key: quota.key,
        used: usedOf(usage, quota),
        limit: quotaLimit(t.limits, quota.key),
        period: quota.period,
      });
    }
    items.push(
      {
        key: FAIR_USE.portalUsers.key,
        used: await t.db.read(countPortalUsers),
        limit: fair.portalUsers,
        period: 'now',
      },
      {
        key: FAIR_USE.portalLinks.key,
        used: await t.db.read(countLiveLinks),
        limit: fair.portalLinks,
        period: 'now',
      },
    );
    return { mode: limitsMode(t.limits), items };
  }),
};
