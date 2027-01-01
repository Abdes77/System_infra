// `views.tenants.*`: the customers as `tenants.list` gives them (../tenants.ts), from the platform's
// tables alone. Nothing is counted, and no customer's own data is opened.
import { tenantsAll } from '@erp/api-contract-admin/modules';
import { sql, staffSqlView } from '../../module-views/index.ts';
import { impl } from '../base.ts';

export const tenants = {
  all: impl.views.tenants.all.handler(
    staffSqlView(tenantsAll, {
      from: sql`platform.tenants t`,
      id: sql`t.id`,
      columns: {
        // `name text not null`; the index `tenants_name_idx (lower(name), id)` serves both ways.
        name: { sql: sql`t.name`, notNull: true, order: sql`lower(t.name)` },
        subdomain: { sql: sql`t.subdomain` },
        status: { sql: sql`t.status` },
        planKey: { sql: sql`t.plan_key` },
        region: { sql: sql`t.region` },
        databaseId: { sql: sql`t.database_id` },
        // `created_at timestamptz not null`; the index `tenants_created_idx (created_at desc, id
        // desc)` serves both ways.
        createdAt: { sql: sql`t.created_at`, notNull: true },
      },
      lookups: {
        // As in `tenants.list`, only an active customer's snapshot counts for a filter; every
        // customer's is shown.
        health: {
          value: sql`h.state`,
          from: sql`platform.tenant_health h`,
          where: sql`h.tenant_id = t.id and t.status = 'active'`,
        },
      },
      // On the primary keys of the two tables, for the customers of the page only.
      finish: async (tx, rows) => {
        const found = await tx.query<{ id: string; health: string | null; day: string | null }>(
          `select p.id::text as id, h.state as health,
                  (select to_char(max(u.day), 'YYYY-MM-DD') from platform.usage_daily u
                    where u.tenant_id = p.id and u.metric = 'api_calls') as day
             from unnest($1::uuid[]) as p(id)
             left join platform.tenant_health h on h.tenant_id = p.id`,
          [rows.map(({ id }) => id)],
        );
        return new Map(found.map(({ id, health, day }) => [id, { health, lastActiveDay: day }]));
      },
    }),
  ),
};
