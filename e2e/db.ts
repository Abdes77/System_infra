// Database helpers of the browser tests. The server has no route that changes the clock, so a
// test that needs "fifteen days later" moves the stored start of the overdue payment back
// itself, connected as `erp_migrator` (the platform URL of `.env.e2e`).
import postgres from 'postgres';

function platformSql() {
  const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL;
  if (!url) throw new Error('e2e/db.ts: MIGRATOR_PLATFORM_DATABASE_URL is not set');
  return postgres(url, { max: 1, onnotice: () => {} });
}

/** Runs `fn` on a connection as `erp_migrator` and closes it. */
async function asMigrator<T>(fn: (sql: ReturnType<typeof platformSql>) => Promise<T>): Promise<T> {
  const sql = platformSql();
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** The Stripe subscription id of the workspace `<subdomain>.ws.localhost`. */
export async function subscriptionIdOf(subdomain: string): Promise<string> {
  return asMigrator(async (sql) => {
    const rows = await sql<{ id: string }[]>`
      select s.stripe_subscription_id as id
        from auth.subscription s
        join platform.tenant_domains d on d.tenant_id = s.reference_id::uuid
       where d.hostname like ${`${subdomain}.%`}
       order by s.period_start desc nulls last
       limit 1`;
    const id = rows[0]?.id;
    if (!id) throw new Error(`e2e/db.ts: no subscription for ${subdomain}`);
    return id;
  });
}

/** Moves the start of the workspace's overdue payment `days` days further into the past. */
export async function movePastDueBack(subdomain: string, days: number): Promise<void> {
  await asMigrator(async (sql) => {
    const rows = await sql`
      update platform.tenant_billing b
         set past_due_since = b.past_due_since - make_interval(days => ${days})
        from platform.tenant_domains d
       where d.tenant_id = b.tenant_id and d.hostname like ${`${subdomain}.%`}
         and b.past_due_since is not null
      returning b.tenant_id`;
    if (rows.length === 0) throw new Error(`e2e/db.ts: ${subdomain} has no overdue payment`);
  });
}

/** Switches `domains.custom` on for the workspace `<subdomain>.ws.localhost` by an override. */
export async function enableCustomDomains(subdomain: string): Promise<void> {
  await asMigrator(async (sql) => {
    await sql`insert into platform.features (key) values ('domains.custom') on conflict do nothing`;
    const rows = await sql`
      insert into platform.tenant_overrides (tenant_id, features)
      select distinct d.tenant_id, '{"domains.custom": true}'::jsonb
        from platform.tenant_domains d
       where d.hostname like ${`${subdomain}.%`}
      on conflict (tenant_id) do update
        set features = platform.tenant_overrides.features || '{"domains.custom": true}'::jsonb
      returning tenant_id`;
    if (rows.length === 0) throw new Error(`e2e/db.ts: no workspace ${subdomain}`);
  });
}

/** Takes the `domains.custom` override of `enableCustomDomains` away again (the seeded state). */
export async function resetCustomDomains(subdomain: string): Promise<void> {
  await asMigrator(async (sql) => {
    await sql`
      update platform.tenant_overrides o
         set features = o.features - 'domains.custom'
        from platform.tenant_domains d
       where d.tenant_id = o.tenant_id and d.hostname like ${`${subdomain}.%`}`;
  });
}

/** Marks the custom domain `hostname` as failing its DNS check since `hoursAgo` hours ago. */
export async function markDomainFailing(hostname: string, hoursAgo: number): Promise<void> {
  await asMigrator(async (sql) => {
    const rows = await sql`
      update platform.tenant_domains
         set status = 'active', verified_at = coalesce(verified_at, now()),
             failing_since = now() - make_interval(hours => ${hoursAgo})
       where hostname = ${hostname}
      returning hostname`;
    if (rows.length === 0) throw new Error(`e2e/db.ts: no domain ${hostname}`);
  });
}
