// `views.plans.*`: the plans as `plans.list` gives them (../plans.ts).
import { plansAll } from '@erp/api-contract-admin/modules';
import { sql, staffSqlView } from '../../module-views/index.ts';
import { impl } from '../base.ts';

export const plans = {
  all: impl.views.plans.all.handler(
    staffSqlView(plansAll, {
      from: sql`platform.plans p`,
      // `plans.list` has the order `p.sort, p.key`, the key by the collation of the database: only the
      // database itself can say it, also for the place of a cursor whose plan is gone. So no list in
      // memory, and no collation is named here.
      id: sql`p.key`,
      idType: 'text',
      // `sort int not null` (platform/0640).
      order: [{ sql: sql`p.sort`, dir: 'asc' }],
      columns: {
        name: { sql: sql`p.name` },
        key: { sql: sql`p.key` },
        status: { sql: sql`p.status` },
        public: { sql: sql`p.public` },
        seatMin: { sql: sql`p.seat_min` },
        seatMax: { sql: sql`p.seat_max` },
        billingPolicy: { sql: sql`p.billing_policy` },
        featureCount: {
          sql: sql`select count(*) from platform.plan_features f where f.plan_key = p.key`,
        },
        tenantCount: {
          sql: sql`select count(*) from platform.tenants t where t.plan_key = p.key`,
        },
      },
    }),
  ),
};
