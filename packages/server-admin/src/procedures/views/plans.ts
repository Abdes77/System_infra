// `views.plans.*`: the plans as `plans.list` gives them (../plans.ts).
import { plansAll } from '@erp/api-contract-admin/modules';
import { staffListView } from '../../module-views/index.ts';
import { impl } from '../base.ts';
import { listPlans } from '../plans.ts';

export const plans = {
  all: impl.views.plans.all.handler(
    staffListView(
      plansAll,
      async () =>
        (await listPlans()).map((plan) => {
          const { key, name, status, seatMin, seatMax, billingPolicy, tenantCount } = plan;
          return {
            id: key,
            sort: plan.sort,
            values: {
              name,
              key,
              status,
              public: plan.public,
              seatMin,
              seatMax,
              billingPolicy,
              featureCount: plan.features.length,
              tenantCount,
            },
          };
        }),
      // The id, which is the key, comes after it.
      { order: ({ sort }) => [{ value: sort, dir: 'asc' }] },
    ),
  ),
};
