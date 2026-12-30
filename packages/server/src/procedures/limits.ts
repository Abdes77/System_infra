// `limits.status`: how close the workspace is to each fair-use limit (docs/design/part-06.md 4.2).
// It reads the request buckets of the tenant and of the caller (`peek`: nothing is charged), the
// tenant's database places in use, the usage of each defined quota, for the two ceilings of the
// portal (`portal.users`, `portal.links`) the tenant's own rows, and whether use above
// `ai.tokens_month` is billed instead of refused (`billedBeyond`). Nothing of another tenant or
// user is read.

import { FAIR_USE, fairUseOf, TAX_QUOTES_PER_DAY, taxQuotesPerDayOf } from '@erp/config';
import { tenantWorkInUse } from '@erp/db';
import { API_CALLS_MONTH } from '../api-keys/usage.ts';
import { billedBeyondOf } from '../billing/beyond.ts';
import { taxQuotesToday } from '../invoicing/tax-quotes.ts';
import { limitsMode } from '../limits/mode.ts';
import { AI_TOKENS_MONTH, definedQuotas, quotaLimit, usageNow, usedOf } from '../limits/quota.ts';
import { rateKey, rateStore } from '../limits/rate.ts';
import { tenantContext } from '../middleware/context.ts';
import { listPeople } from '../notifications/people.ts';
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
      period: 'minute' | 'now' | 'day' | 'month';
      billedBeyond: boolean;
      people?: { name: string | null; used: number }[];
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
        used: usedOf(usage, quota),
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
    // Each question costs money, so who may see the members' use sees who asked.
    if (t.features.includes('finance.tax_provider')) {
      const { used, people } = await taxQuotesToday(t.db, new Date());
      const most = people.slice(0, 10);
      const names = new Map(
        (await listPeople(t.tenant.id, { ids: most.map(({ userId }) => userId) })).map(
          ({ id, name }) => [id, name],
        ),
      );
      items.push({
        key: TAX_QUOTES_PER_DAY.key,
        used,
        limit: taxQuotesPerDayOf(t.limits),
        period: 'day',
        billedBeyond: false,
        people: most.map((person) => ({
          name: names.get(person.userId) ?? null,
          used: person.used,
        })),
      });
    }
    return { mode: limitsMode(t.limits), items };
  }),
};
