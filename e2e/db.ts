// Database helpers of the browser tests. The server has no route that changes the clock, so a
// test that needs "fifteen days later" moves the stored start of the overdue payment back
// itself, connected as `erp_migrator` (the platform URL of `.env.e2e`). The job system is read
// the same way: the outbox and the heartbeats as `erp_migrator` on the tenant URL (the tenant is
// set for the transaction that reads `tenant.outbox`), the pointers of `jobs.due` as
// `erp_dispatch` through the dispatch URL, the only role that may read them.
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { baseSha256, contentSha256 } from '../packages/server/src/automations/hash';
import { KNOWLEDGE_EXTRACT } from '../packages/server/src/knowledge/automation';

type Sql = ReturnType<typeof postgres>;

function sqlOf(variable: string): Sql {
  const url = process.env[variable];
  if (!url) throw new Error(`e2e/db.ts: ${variable} is not set`);
  return postgres(url, { max: 1, onnotice: () => {} });
}

/** Runs `fn` on a connection to the URL in `variable` and closes it. */
async function withSql<T>(variable: string, fn: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = sqlOf(variable);
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Runs `fn` on a connection as `erp_migrator` to the platform database and closes it. */
function asMigrator<T>(fn: (sql: Sql) => Promise<T>): Promise<T> {
  return withSql('MIGRATOR_PLATFORM_DATABASE_URL', fn);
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

/**
 * Switches the feature `key` on for the workspace `<subdomain>.ws.localhost` by an override, or
 * takes that override away again (the seeded state). The server reads a tenant's features with a
 * delay of up to 30 s: wait until `me.get` shows the change.
 */
export async function setFeatureOverride(
  subdomain: string,
  key: string,
  on: boolean,
): Promise<void> {
  await asMigrator(async (sql) => {
    if (!on) {
      await sql`
        update platform.tenant_overrides o
           set features = o.features - ${key}::text
          from platform.tenant_domains d
         where d.tenant_id = o.tenant_id and d.hostname like ${`${subdomain}.%`}`;
      return;
    }
    await sql`insert into platform.features (key) values (${key}) on conflict do nothing`;
    const rows = await sql`
      insert into platform.tenant_overrides (tenant_id, features)
      select distinct d.tenant_id, jsonb_build_object(${key}::text, true)
        from platform.tenant_domains d
       where d.hostname like ${`${subdomain}.%`}
      on conflict (tenant_id) do update
        set features = platform.tenant_overrides.features || excluded.features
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

/** The tenant id of the workspace `<subdomain>.ws.localhost`. */
export async function tenantIdOf(subdomain: string): Promise<string> {
  return asMigrator(async (sql) => {
    const rows = await sql<{ id: string }[]>`
      select tenant_id::text as id from platform.tenant_domains
       where hostname like ${`${subdomain}.%`} limit 1`;
    const id = rows[0]?.id;
    if (!id) throw new Error(`e2e/db.ts: no tenant for ${subdomain}`);
    return id;
  });
}

/** An outbox row as the job system sees it. */
export interface OutboxEvent {
  id: string;
  createdAt: Date;
  processedAt: Date | null;
}

/** The outbox row of `topic` whose payload names record `recordId`, read inside the tenant. */
export async function recordEventOf(
  tenantId: string,
  topic: string,
  recordId: string,
): Promise<OutboxEvent | null> {
  return withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      const rows = await tx<{ id: string; created_at: Date; processed_at: Date | null }[]>`
        select id::text as id, created_at, processed_at from (
          select id, tenant_id, topic, payload, created_at, processed_at from tenant.outbox_v2
          union all
          select id, tenant_id, topic, payload, created_at, processed_at from tenant.outbox
        ) o
         where tenant_id = ${tenantId}::uuid and topic = ${topic} and payload->>'id' = ${recordId}
         order by created_at`;
      const row = rows[0];
      return row ? { id: row.id, createdAt: row.created_at, processedAt: row.processed_at } : null;
    }),
  );
}

/** Runs `fn` in one transaction inside the workspace `<subdomain>.ws.localhost`, as `erp_migrator`. */
async function inTenant<T>(
  subdomain: string,
  fn: (tx: postgres.TransactionSql, tenantId: string) => Promise<T>,
): Promise<T> {
  const tenantId = await tenantIdOf(subdomain);
  return withSql(
    'MIGRATOR_TENANT_DATABASE_URL',
    (sql) =>
      sql.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
        return fn(tx, tenantId);
      }) as Promise<T>,
  );
}

/**
 * Gives the kept conversation `id` of the workspace another access digest than its owner has: the
 * server then sees that the access changed since, as after a change of role.
 */
export async function changeConversationAccess(subdomain: string, id: string): Promise<void> {
  await inTenant(subdomain, async (tx, tenantId) => {
    const rows = await tx`
      update tenant.ai_conversations set access_digest = ${'0'.repeat(64)}
       where tenant_id = ${tenantId}::uuid and id = ${id}::uuid
      returning id`;
    if (rows.length === 0) throw new Error(`e2e/db.ts: ${subdomain} has no conversation ${id}`);
  });
}

/** Lets the hour of the open proposal `id` of the AI chat be over since a minute. */
export async function expireProposal(subdomain: string, id: string): Promise<void> {
  await inTenant(subdomain, async (tx, tenantId) => {
    const rows = await tx`
      update tenant.ai_proposals set expires_at = now() - interval '1 minute'
       where tenant_id = ${tenantId}::uuid and id = ${id}::uuid and state = 'proposed'
      returning id`;
    if (rows.length === 0) throw new Error(`e2e/db.ts: ${subdomain} has no open proposal ${id}`);
  });
}

/**
 * Leaves the open proposal `id` as a Confirm leaves it when the server stops before the action
 * ran: begun, with nothing done.
 */
export async function beginProposal(subdomain: string, id: string): Promise<void> {
  await inTenant(subdomain, async (tx, tenantId) => {
    const rows = await tx`
      update tenant.ai_proposals set decided_at = now()
       where tenant_id = ${tenantId}::uuid and id = ${id}::uuid
         and state = 'proposed' and decided_at is null
      returning id`;
    if (rows.length === 0) throw new Error(`e2e/db.ts: ${subdomain} has no open proposal ${id}`);
  });
}

/**
 * Puts `values` (by field id) in the place of those of the open proposal `id`, past every check of
 * the server: what an attacker with the database, or a changed configuration, would leave.
 */
export async function forgeProposal(
  subdomain: string,
  id: string,
  values: Record<string, string>,
): Promise<void> {
  await inTenant(subdomain, async (tx, tenantId) => {
    const rows = await tx`
      update tenant.ai_proposals set "values" = ${tx.json(values)}
       where tenant_id = ${tenantId}::uuid and id = ${id}::uuid and state = 'proposed'
      returning id`;
    if (rows.length === 0) throw new Error(`e2e/db.ts: ${subdomain} has no open proposal ${id}`);
  });
}

/** What the audit log holds of the proposal `id`: the actions, oldest first. */
export async function auditOfProposal(subdomain: string, id: string): Promise<string[]> {
  return inTenant(subdomain, async (tx, tenantId) => {
    // A tenant writes to one of the two tables; the other has none of its rows.
    const rows = await tx<{ action: string }[]>`
      select action from (
        select id, tenant_id, action, object_kind, object_id from tenant.audit_log_v2
        union all
        select id, tenant_id, action, object_kind, object_id from tenant.audit_log
      ) a
       where tenant_id = ${tenantId}::uuid and object_kind = 'ai_proposal' and object_id = ${id}
       order by id`;
    return rows.map((r) => r.action);
  });
}

/** The ids of the workflow runs that the command of the proposal `id` started. */
export async function runsOfProposal(subdomain: string, id: string): Promise<string[]> {
  return inTenant(subdomain, async (tx, tenantId) => {
    const [proposal] = await tx<{ command: string }[]>`
      select command_id::text as command from tenant.ai_proposals
       where tenant_id = ${tenantId}::uuid and id = ${id}::uuid`;
    if (!proposal) throw new Error(`e2e/db.ts: ${subdomain} has no proposal ${id}`);
    const rows = await tx<{ id: string }[]>`
      select id::text as id from tenant.workflow_runs
       where tenant_id = ${tenantId}::uuid and trigger_key = ${`btn:${proposal.command}`}`;
    return rows.map((r) => r.id);
  });
}

/** The number of workflow runs on the record `recordId`. */
export async function runsOnRecord(subdomain: string, recordId: string): Promise<number> {
  return inTenant(subdomain, async (tx, tenantId) => {
    const rows = await tx<{ n: number }[]>`
      select count(*)::int as n from tenant.workflow_runs
       where tenant_id = ${tenantId}::uuid and record_id = ${recordId}::uuid`;
    return rows[0]?.n ?? 0;
  });
}

/**
 * Sets the state of a stored calculated field, read and written inside the tenant: the calculation
 * itself is too quick to be seen in a browser. The server remembers a field that is ready, so a
 * test sets `filling` before the field is first sorted, filtered or totalled by.
 */
export async function setComputedState(
  tenantId: string,
  fieldId: string,
  state: 'filling' | 'ready',
): Promise<void> {
  await withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      const rows = await tx`
        update tenant.computed_fields set state = ${state}
         where tenant_id = ${tenantId}::uuid and field_id = ${fieldId}::uuid
        returning field_id`;
      if (rows.length === 0) throw new Error(`e2e/db.ts: ${fieldId} is not a stored calculation`);
    }),
  );
}

/** The number of pointers in `jobs.due` for one outbox row, read as `erp_dispatch`. */
export async function pointerCount(outboxId: string): Promise<number> {
  return withSql('DISPATCH_TENANT_DATABASE_URL', async (sql) => {
    const rows = await sql<{ n: number }[]>`
      select count(*)::int as n from jobs.due where outbox_id = ${outboxId}::uuid`;
    return rows[0]?.n ?? 0;
  });
}

/** The heartbeats of `jobs.workers`: kind and seconds since the last beat, newest first. */
export async function workerHeartbeats(): Promise<{ kind: string; ageSeconds: number }[]> {
  return withSql('MIGRATOR_TENANT_DATABASE_URL', async (sql) => {
    const rows = await sql<{ kind: string; age: number }[]>`
      select kind, extract(epoch from now() - seen_at)::float8 as age from jobs.workers
       order by seen_at desc`;
    return rows.map((r) => ({ kind: r.kind, ageSeconds: Number(r.age) }));
  });
}

/**
 * An open failure of the job `auth.invitation.email` for tenant acme, for the Operations page: an
 * unprocessed outbox row (topic `invitation.create`, a payload that names no invitation, ten
 * attempts) and the `jobs.failures` row that points at it. Returns the failure id. A retried copy
 * of it ends quietly in the worker of the stack.
 */
export async function seedFailedJob(): Promise<string> {
  const tenantId = await tenantIdOf('acme');
  const outboxId = randomUUID();
  const failureId = randomUUID();
  await withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      await tx`
        insert into tenant.outbox (tenant_id, id, topic, payload, attempts)
        values (${tenantId}::uuid, ${outboxId}::uuid, 'invitation.create',
                ${tx.json({ note: 'seeded by e2e/admin/operations.spec.ts' })}, 10)`;
      await tx`
        insert into jobs.failures (id, queue, job, tenant_id, outbox_id, attempts, code, message)
        values (${failureId}::uuid, 'interactive', 'auth.invitation.email', ${tenantId}::uuid,
                ${outboxId}::uuid, 10, 'SEEDED', 'Seeded by the Operations test')`;
    }),
  );
  return failureId;
}

/**
 * Links the tenant to a Stripe customer of the stand-in: the `stripe_customer_id` of its
 * organization (which a tenant made by the staff API does not have yet, so one is made), written as
 * `erp_migrator`.
 */
export async function setStripeCustomer(tenantId: string, customerId: string): Promise<void> {
  await asMigrator(async (sql) => {
    const rows = await sql`
      update auth.organization set stripe_customer_id = ${customerId}
       where id = ${tenantId}::uuid
      returning id`;
    if (rows.length > 0) return;
    const made = await sql`
      insert into auth.organization (id, name, slug, created_at, stripe_customer_id)
      select t.id, t.name, t.id::text, now(), ${customerId}
        from platform.tenants t where t.id = ${tenantId}::uuid
      returning id`;
    if (made.length === 0) throw new Error(`e2e/db.ts: no tenant ${tenantId}`);
  });
}

/**
 * Removes (marks deleted, as the store does) every record of the type in the workspace whose text
 * field `fieldId` starts with `prefix`, and their index and search rows: the cleanup of a test
 * that made too many records to remove one by one. Answers how many there were.
 */
export async function removeRecordsStarting(
  subdomain: string,
  typeId: string,
  fieldId: string,
  prefix: string,
): Promise<number> {
  const tenantId = await tenantIdOf(subdomain);
  return withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      let removed = 0;
      // A tenant's records are in one of the two tables; the other has none of them.
      for (const [table, index] of [
        ['records', 'record_index'],
        ['records_v2', 'record_index_v2'],
      ] as const) {
        const rows = await tx<{ id: string }[]>`
          update ${tx(`tenant.${table}`)} set deleted_at = now()
           where tenant_id = ${tenantId}::uuid and type_id = ${typeId}::uuid
             and deleted_at is null and starts_with(data ->> ${fieldId}, ${prefix})
          returning id::text as id`;
        if (rows.length === 0) continue;
        removed += rows.length;
        await tx`
          delete from ${tx(`tenant.${index}`)}
           where tenant_id = ${tenantId}::uuid and record_id = any(${rows.map((r) => r.id)}::uuid[])`;
        await tx`
          delete from tenant.search_index
           where tenant_id = ${tenantId}::uuid and type_id = ${typeId}::uuid
             and record_id = any(${rows.map((r) => r.id)}::uuid[])`;
      }
      return removed;
    }),
  );
}

/**
 * Registers `knowledge.extract` as the fleet tick would (the browser stack runs no fleet work):
 * the row, and version 1 with the text of the code in use. Beside it version 2, a text that was in
 * use before (state `kept`), for staff to put back. What is there already stays as it is.
 */
export async function registerKnowledgeExtract(): Promise<void> {
  const { key, format, base } = KNOWLEDGE_EXTRACT;
  const earlier = { ...base, wording: 'give a title and the fact in one short sentence' };
  await asMigrator(async (sql) => {
    await sql.begin(async (tx) => {
      const made = await tx`
        insert into platform.automations (key, in_use, base, replaced_at, base_seen, base_seen_since)
        values (${key}, 1, 1, now(), ${baseSha256({ format, content: base })}, now())
        on conflict do nothing
        returning key`;
      if (made.length > 0) {
        await tx`
          insert into platform.automation_events (id, key, number, event)
          values (${randomUUID()}::uuid, ${key}, 1, 'registered')`;
      }
      const versions = [
        { number: 1, parent: null, origin: 'code', content: base, state: 'in_use' },
        { number: 2, parent: 1, origin: 'improver', content: earlier, state: 'kept' },
      ];
      for (const v of versions) {
        await tx`
          insert into platform.automation_versions
            (key, number, parent, origin, format, content, sha256, state, last_in_use_at)
          values (${key}, ${v.number}, ${v.parent}, ${v.origin}, ${format}, ${tx.json(v.content)},
                  ${contentSha256(v.content)}, ${v.state}, now())
          on conflict do nothing`;
      }
    });
  });
}
