// Database helpers of the browser tests. The server has no route that changes the clock, so a
// test that needs "fifteen days later" moves the stored start of the overdue payment back
// itself, connected as `erp_migrator` (the platform URL of `.env.e2e`). The job system is read
// the same way: the outbox and the heartbeats as `erp_migrator` on the tenant URL (the tenant is
// set for the transaction that reads `tenant.outbox`), the pointers of `jobs.due` as
// `erp_dispatch` through the dispatch URL, the only role that may read them.
import { createHash, randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { baseSha256, contentSha256 } from '../packages/server/src/automations/hash';
import { KNOWLEDGE_EXTRACT } from '../packages/server/src/knowledge/automation';
import { canonicalSite } from '../packages/site/src/canonical';
import type { SiteDoc } from '../packages/site/src/doc';
import { EXAMPLE_SITES } from '../packages/site/src/examples/index';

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
 * test sets `filling` before the first list or total of the type and before the first page that
 * reads its calculated values (`records.computed`).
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
 * An open alert that the customer `tenantId` is in trouble, as the rule `tenant_bad` raises it, with
 * a key of its own; the browser's stack runs no rules (`FLEET_TICKS=off`), so none resolves it.
 * Returns its id. Take it away with `removeAlert`.
 */
export async function seedAlert(tenantId: string): Promise<string> {
  const id = randomUUID();
  await asMigrator(async (sql) => {
    const params = { tenantId, reason: 'errors_high', refreshedAt: new Date().toISOString() };
    await sql`
      insert into platform.alerts (id, key, rule, severity, code, subject_kind, subject_id, params)
      values (${id}::uuid, ${`tenant_bad:e2e-${id}`}, 'tenant_bad', 'warning', 'tenant_bad', 'tenant',
              ${tenantId}, ${sql.json(params)})`;
  });
  return id;
}

/** An open alert that somebody pays for the closed workspace `tenantId`: one that staff close by hand. */
export async function seedPaymentAlert(tenantId: string): Promise<string> {
  const id = randomUUID();
  await asMigrator(async (sql) => {
    const params = {
      tenantId,
      subscriptionId: 'sub_e2e',
      invoiceId: 'in_e2e',
      reason: 'workspace_closed',
    };
    await sql`
      insert into platform.alerts (id, key, rule, severity, code, subject_kind, subject_id, params)
      values (${id}::uuid, ${`billing_unattached:e2e-${id}`}, 'billing_unattached', 'critical',
              'billing_unattached', 'tenant', ${tenantId}, ${sql.json(params)})`;
  });
  return id;
}

/** Takes an alert of `seedAlert` or `seedPaymentAlert` away again. */
export async function removeAlert(id: string): Promise<void> {
  await asMigrator((sql) => sql`delete from platform.alerts where id = ${id}::uuid`);
}

/** Takes one run of the isolation check away again. */
export async function removeIsolationCheck(id: string): Promise<void> {
  await asMigrator((sql) => sql`delete from platform.isolation_checks where id = ${id}::uuid`);
}

/**
 * Puts the workspace `tenantId` on version `version` of the template `templateId` alone. The staff
 * API makes every workspace on the newest CRM template; a test with a template of its own needs a
 * customer that nobody else's upgrade touches. For a workspace just made, before anybody uses it.
 */
export async function pinToTemplate(
  tenantId: string,
  templateId: string,
  version: number,
): Promise<void> {
  await withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      const rows = await tx`
        update tenant.config_versions set pins = ${tx.json([{ templateId, version }])}
         where tenant_id = ${tenantId}::uuid and version = 1
        returning version`;
      if (rows.length === 0) throw new Error(`e2e/db.ts: ${tenantId} has no configuration`);
    }),
  );
}

/** Takes the upgrades in waves of a template away again, with what the tick from outside left. */
export async function removeRollouts(templateId: string): Promise<void> {
  await asMigrator(async (sql) => {
    const rows = await sql<{ id: string }[]>`
      select id::text as id from platform.rollouts where template_id = ${templateId}::uuid`;
    for (const { id } of rows) {
      await sql`delete from platform.alerts where key = ${`rollout_paused:${id}`}`;
      await sql`delete from platform.job_cursors where name like ${`e2e.${id}.%`}`;
      await sql`delete from platform.rollout_targets where rollout_id = ${id}::uuid`;
      await sql`delete from platform.rollouts where id = ${id}::uuid`;
    }
  });
}

/** Takes the change sets with this name, and what is kept of their applying, away again. */
export async function removeChangeSets(name: string): Promise<void> {
  await asMigrator(async (sql) => {
    await sql`
      delete from platform.change_set_runs r using platform.change_sets s
       where s.id = r.change_set_id and s.name = ${name}`;
    await sql`delete from platform.change_sets where name = ${name}`;
  });
}

/**
 * The calendar day (UTC) `days` days before `now`, as `yyyy-mm-dd`. A test that writes days and looks
 * for them later hands the same `now` to both, so that midnight between the two moves nothing.
 */
export const dayAgo = (days: number, now = Date.now()): string =>
  new Date(now - days * 86_400_000).toISOString().slice(0, 10);

/**
 * A measurement that says the customer `tenantId` is in trouble, as the fleet tick writes it (the
 * browser's stack runs none), and numbers for every third of the 90 days that end at `now`. Take them
 * away with `removeHealth`.
 */
export async function seedHealth(tenantId: string, now: number): Promise<void> {
  const reasons = [
    { code: 'errors_high', value: 412 },
    { code: 'near_limit', metric: 'records', value: 46_000, limit: 50_000 },
  ];
  await asMigrator(async (sql) => {
    await sql`
      insert into platform.tenant_health
        (tenant_id, refreshed_at, state, reasons, last_active_day, api_calls_7d, api_errors_7d,
         emails_30d, ai_tokens_30d, records, seats, storage_bytes, config_version)
      values (${tenantId}::uuid, now(), 'bad', ${sql.json(reasons)}, ${dayAgo(1, now)}::date, 18200, 412,
              960, 1250000, 46000, 12, 7340032000, 3)`;
    await sql`
      insert into platform.usage_daily (tenant_id, day, metric, value)
      select ${tenantId}::uuid, ${dayAgo(0, now)}::date - ago, metric,
             (first + (90 - ago) * step)::bigint
        from generate_series(0, 87, 3) as ago,
             (values ('api_calls', 900, 20), ('api_errors', 2, 1), ('records', 28000, 200))
               as m (metric, first, step)`;
  });
}

/** Takes the measurement and the numbers of `seedHealth` away again. */
export async function removeHealth(tenantId: string): Promise<void> {
  await asMigrator(async (sql) => {
    await sql`delete from platform.usage_daily where tenant_id = ${tenantId}::uuid`;
    await sql`delete from platform.tenant_health where tenant_id = ${tenantId}::uuid`;
  });
}

/** The restores of a customer that `seedRestores` wrote. */
export interface SeededRestores {
  /** A finished preview of a few minutes ago, from which a restore can be started. */
  previewId: string;
  /** A restore that was finished two days ago. */
  pastId: string;
  /** The moment that undoes it, to the second. */
  undoAt: Date;
}

const HOUR = 3_600_000;
const spent = (...phases: string[]) => Object.fromEntries(phases.map((phase) => [phase, 1200]));

/** Writes one row of `platform.tenant_restore_runs`, asked for by the staff member `email`. */
async function writeRestoreRun(
  sql: Sql,
  email: string,
  run: {
    tenantId: string;
    at: Date;
    previewId: string | null;
    state: string;
    report: Record<string, unknown>;
    /** When it was asked for; the copy stood half a minute later. */
    createdAt: Date;
    swappedAt?: Date;
    finishedAt?: Date;
  },
): Promise<string> {
  const id = randomUUID();
  const started = new Date(run.createdAt.getTime() + 30_000);
  const rows = await sql`
    insert into platform.tenant_restore_runs
      (id, tenant_id, at, dry_run, preview_id, reason, requested_by, via, state, source_kind,
       report, created_at, started_at, swapped_at, finished_at)
    select ${id}::uuid, ${run.tenantId}::uuid, ${run.at}, ${run.previewId === null},
           ${run.previewId}::uuid, 'A wrong import changed the repairs', s.id, 'api', ${run.state},
           'neon', ${sql.json(run.report as Parameters<Sql['json']>[0])}, ${run.createdAt},
           ${started}, ${run.swappedAt ?? null}, ${run.finishedAt ?? null}
      from staff."user" s where s.email = ${email}
    returning id`;
  if (rows.length === 0) throw new Error(`e2e/db.ts: no staff member ${email}`);
  return id;
}

/** What the counting phase leaves in a report; `typeId` is a record type of the customer. */
const countedReport = (typeId: string) => {
  const [gone, changed, role, page] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  return {
    tables: {
      comments: { kind: 'restore', removed: 3, added: 1, kept: 58 },
      record_counters: { kind: 'counter', removed: 0, added: 0, kept: 2 },
      record_links: { kind: 'restore', removed: 0, added: 0, kept: 0 },
      records: { kind: 'restore', removed: 12, added: 4, kept: 230 },
    },
    records: { [typeId]: { live: 242, snapshot: 234, removed: 12, added: 4 } },
    // Deleted since: the start asks what happens to them, and to the file that nothing keeps off.
    deleted: {
      total: 3,
      byType: { [typeId]: 3 },
      ids: [randomUUID(), randomUUID(), randomUUID()],
      complete: true,
      comments: { total: 1, ids: [randomUUID()], complete: true },
      files: { total: 1, ids: [randomUUID()], complete: true },
    },
    changedRecords: { [typeId]: 6 },
    keepLive: { audit_log: 1804, email_sends: 96 },
    outbox: { setAside: 2, byTopic: {}, ids: [] },
    access: {
      membersRemoved: [],
      membersNotRestored: [gone, randomUUID()],
      membersGone: [],
      membersRestored: [],
      rolesLowered: [],
      rolesRaised: [],
      rolesKeptLive: [],
      tenantRolesChanged: [changed],
      roleDefinitionsChanged: [{ roleId: role, apiKeys: 1, portalUsers: 0, webhookEndpoints: 0 }],
      orgUnitsChanged: [],
      configAccessChanged: [{ kind: 'page', id: page }],
      review: [`page:${page}:print`, `role:${role}:print`, `user:${changed}:print`],
      giveBack: [`member:${gone}:member`],
      invitationsRemoved: [],
      sessionsEnded: [],
    },
    links: { revoked: 2 },
    objects: { checked: true, missing: 0, missingIds: [], newerKept: 1, newerIds: [] },
    schema: { migrationsSince: [], onlineStepsSince: [] },
  };
};

/**
 * The restores of the customer `tenantId` as the staff worker would have left them, asked for by the
 * staff member `email`: an old preview with the restore made from it, and a new preview. The
 * browser's stack has no source for copies, so no run gets anywhere there. The customer, just made
 * by the test, becomes 100 days old, because no moment before its making can be restored. Take the
 * runs away with `removeRestores`.
 */
export async function seedRestores(
  tenantId: string,
  typeId: string,
  email: string,
): Promise<SeededRestores> {
  const now = Date.now();
  const swappedAt = new Date(now - 48 * HOUR);
  swappedAt.setUTCSeconds(18, 0);
  const undoAt = new Date(swappedAt.getTime() - 1000);
  const before = ['requested', 'snapshot', 'checking', 'counting'];
  const report = countedReport(typeId);
  return asMigrator(async (sql) => {
    await sql`
      update platform.tenants set created_at = now() - interval '100 days'
       where id = ${tenantId}::uuid`;
    const old = await writeRestoreRun(sql, email, {
      tenantId,
      at: new Date(now - 72 * HOUR),
      previewId: null,
      state: 'done',
      report: { ...report, durations: spent(...before, 'finishing') },
      createdAt: new Date(now - 50 * HOUR),
      finishedAt: new Date(now - 49.9 * HOUR),
    });
    const pastId = await writeRestoreRun(sql, email, {
      tenantId,
      at: new Date(now - 72 * HOUR),
      previewId: old,
      state: 'done',
      report: {
        ...report,
        durations: spent(...before, 'staging', 'swapping', 'auth', 'finishing'),
        keptDeleted: 3,
        keptAlong: 0,
        keptComments: 1,
        undoAt: undoAt.toISOString(),
      },
      createdAt: new Date(now - 48.1 * HOUR),
      swappedAt,
      finishedAt: new Date(swappedAt.getTime() + 60_000),
    });
    const previewId = await writeRestoreRun(sql, email, {
      tenantId,
      at: new Date(now - 24 * HOUR),
      previewId: null,
      state: 'done',
      report: { ...report, durations: spent(...before, 'finishing') },
      createdAt: new Date(now - HOUR / 10),
      finishedAt: new Date(now - HOUR / 12),
    });
    return { previewId, pastId, undoAt };
  });
}

/** A restore under way from the preview `previewId`, before its data is exchanged. */
export async function seedRunningRestore(
  tenantId: string,
  previewId: string,
  email: string,
): Promise<string> {
  return asMigrator(async (sql) => {
    const [preview] = await sql<{ at: Date; report: Record<string, unknown> }[]>`
      select at, report from platform.tenant_restore_runs where id = ${previewId}::uuid`;
    if (!preview) throw new Error(`e2e/db.ts: no preview ${previewId}`);
    return writeRestoreRun(sql, email, {
      tenantId,
      at: preview.at,
      previewId,
      state: 'staging',
      report: {
        ...preview.report,
        durations: spent('requested', 'snapshot', 'checking', 'counting'),
      },
      createdAt: new Date(Date.now() - 60_000),
    });
  });
}

/** Takes every restore of a customer that a test made away again. */
export async function removeRestores(tenantId: string): Promise<void> {
  await asMigrator(
    (sql) => sql`delete from platform.tenant_restore_runs where tenant_id = ${tenantId}::uuid`,
  );
}

/** What `seedCatalogue` wrote into the catalogue of businesses. */
export interface SeededCatalogue {
  /** A release that is ready, newer than every real one; it is never put into use. */
  release: string;
  /** An older one whose files are gone. */
  gone: string;
  /** The change that says it was put into use, and the one that took the business out. */
  changeId: string;
  removalChangeId: string;
  removalId: string;
  placeId: string;
}

/**
 * Two releases, a change and a business taken out, all noted by the staff member `email`, as the
 * import and the staff API would write them; no file belongs to them and none is in use, because
 * that would hold for every customer of the stack. Take them away with `removeCatalogue`.
 */
export async function seedCatalogue(email: string): Promise<SeededCatalogue> {
  const [release, gone] = await freeReleases();
  const made: SeededCatalogue = {
    release,
    gone,
    changeId: randomUUID(),
    removalChangeId: randomUUID(),
    removalId: randomUUID(),
    placeId: randomUUID(),
  };
  const reason = 'The owner asked for it';
  const countries = {
    AT: { places: 512_400, withSite: 201_300, withPhone: 388_100, packedBytes: 48_200_000 },
    DE: { places: 4_213_000, withSite: 1_904_000, withPhone: 3_120_000, packedBytes: 412_000_000 },
    NL: { places: 1_020_500, withSite: 498_000, packedBytes: 96_400_000 },
  };
  await asMigrator((sql) =>
    sql.begin(async (tx) => {
      const [staff] = await tx<{ id: string }[]>`
        select id::text as id from staff."user" where email = ${email}`;
      if (!staff) throw new Error(`e2e/db.ts: no staff member ${email}`);
      await tx`
        insert into platform.finder_catalogues
          (release, source, state, places, countries, imported_at, activated_at, cleaned_at)
        values (${release}, 'overture', 'ready', 5745900, ${tx.json(countries)},
                now() - interval '2 days', null, null),
               (${gone}, 'overture', 'old', 5611000, ${tx.json({ AT: countries.AT })},
                now() - interval '62 days', now() - interval '60 days', now() - interval '1 day')`;
      await tx`
        insert into platform.finder_removals (id, place_id, reason, by)
        values (${made.removalId}::uuid, ${made.placeId}, ${reason}, ${staff.id}::uuid)`;
      const removed = {
        id: made.removalId,
        placeId: made.placeId,
        source: null,
        recordId: null,
        reason,
      };
      const used = { release: gone, content: '0'.repeat(32) };
      await tx`
        insert into platform.finder_changes (id, kind, subject, before, after, reason, by)
        values (${made.changeId}::uuid, 'catalogue', 'places', null, ${tx.json(used)},
                'The first release for customers', ${staff.id}::uuid),
               (${made.removalChangeId}::uuid, 'removal', ${made.removalId}, null,
                ${tx.json(removed)}, ${reason}, ${staff.id}::uuid)`;
    }),
  );
  return made;
}

/** Two names of releases that no row has, of a year that no import reaches; the newer one first. */
async function freeReleases(): Promise<[string, string]> {
  const day = `20${90 + Math.floor(Math.random() * 10)}-12-${10 + Math.floor(Math.random() * 18)}`;
  const names: [string, string] = [`${day}.1`, `${day}.0`];
  const taken = await asMigrator(
    (sql) => sql`select 1 from platform.finder_catalogues where release = any(${names})`,
  );
  return taken.length === 0 ? names : freeReleases();
}

/** Takes what `seedCatalogue` wrote away again. */
export async function removeCatalogue(made: SeededCatalogue): Promise<void> {
  await asMigrator((sql) =>
    sql.begin(async (tx) => {
      const changes = [made.changeId, made.removalChangeId];
      await tx`delete from platform.finder_changes where id = any(${changes}::uuid[])`;
      await tx`delete from platform.finder_removals where id = ${made.removalId}::uuid`;
      await tx`
        delete from platform.finder_catalogues where release = any(${[made.release, made.gone]})`;
    }),
  );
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

/** What is kept of the visitors of a website (track TWS3); nobody else names a row of these. */
const VISIT_TABLES = [
  'site_beacons',
  'site_visits',
  'site_days',
  'site_steps',
  'site_consents',
  'site_visitors',
] as const;

/** A row of one of them as JSON, by the names of its columns. */
export type VisitRow = Record<string, unknown>;

/** Every row that is kept of the visitors of a website, by table. */
export async function visitRows(
  subdomain: string,
  siteId: string,
): Promise<Record<(typeof VISIT_TABLES)[number], VisitRow[]>> {
  const tenantId = await tenantIdOf(subdomain);
  return withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      const found = {} as Record<(typeof VISIT_TABLES)[number], VisitRow[]>;
      for (const table of VISIT_TABLES) {
        const rows = await tx<{ row: VisitRow }[]>`
          select to_jsonb(t) as row from ${tx(`tenant.${table}`)} t
           where t.tenant_id = ${tenantId}::uuid and t.site_id = ${siteId}::uuid`;
        found[table] = rows.map(({ row }) => row);
      }
      return found;
    }),
  );
}

/** Gives a visitor an outcome: a form of the page `contact` became the record, as if sent there. */
export async function seedOutcome(
  subdomain: string,
  of: { siteId: string; versionId: string; visitorId: string; typeId: string; recordId: string },
): Promise<void> {
  await inTenant(subdomain, async (tx, tenantId) => {
    await tx`
      insert into tenant.site_outcomes
        (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind,
         visitor_id, type_id, record_id, lead_type_id, lead_record_id, consent)
      values (${tenantId}::uuid, ${randomUUID()}::uuid, ${of.siteId}::uuid, ${of.versionId}::uuid,
         'contact', 'contact-form', 'form', ${randomUUID()}::uuid, 'lead', ${of.visitorId}::uuid,
         ${of.typeId}::uuid, ${of.recordId}::uuid, ${of.typeId}::uuid, ${of.recordId}::uuid,
         'granted')`;
  });
}

/** A website as `seedHeldSite` made it. */
export interface HeldSite {
  siteId: string;
  /** The free address, without a port. */
  address: string;
  /** What the version that is held says, and where its link leads. */
  says: string;
  link: string;
}

/**
 * Gives the workspace a website called `name` that is online, with a newer version that the look
 * holds for staff, as rows: the look of this stack lets everything pass. `removeSite` takes it away.
 */
export async function seedHeldSite(subdomain: string, name: string): Promise<HeldSite> {
  const tenantId = await tenantIdOf(subdomain);
  const example = EXAMPLE_SITES.find(({ imageIds }) => imageIds.length === 0);
  if (!example) throw new Error('e2e/db.ts: no example website without pictures');
  const shown = { ...structuredClone(example.doc), name };
  const says = 'Type the password of your bank here.';
  const link = 'https://bank.example.test/login';
  const asks = {
    ...{ id: 'held', part: 'text', variant: 'plain', facts: [] },
    content: { title: null, body: { en: `${says} [Go on](${link})` }, picture: null },
  } as const;
  const pages = shown.pages.map((page, n) =>
    n === 0 ? { ...page, sections: [...page.sections, asks] } : page,
  );
  const held = { ...shown, pages };
  const address = `${subdomain}.${sitesDomain()}`;
  const siteId = await putSite(tenantId, name, address, [shown, held]);
  return { siteId, address, says, link };
}

/** The domain of the free addresses, without a port. */
const sitesDomain = (): string =>
  (process.env.SITES_DOMAIN || 'sites.localhost:3103').split(':')[0] as string;

/**
 * A website at `address` as rows: the first document is online, the second, when there is one, is a
 * newer version that the look holds for staff.
 */
async function putSite(
  tenantId: string,
  name: string,
  address: string,
  [shown, held]: readonly [SiteDoc, SiteDoc?],
): Promise<string> {
  const hashOf = (doc: SiteDoc) =>
    createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');
  const [siteId, live, yes] = [randomUUID(), randomUUID(), randomUUID()];
  await withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      await tx`
        insert into tenant.sites (tenant_id, id, name)
        values (${tenantId}::uuid, ${siteId}::uuid, ${name})`;
      const waits = randomUUID();
      for (const [id, number, doc] of [
        [live, 1, shown],
        [waits, 2, held],
      ] as const) {
        if (!doc) continue;
        await tx`
          insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
          values (${tenantId}::uuid, ${id}::uuid, ${siteId}::uuid, ${number}, 'person',
                  ${tx.json(doc as never)}, ${hashOf(doc)})`;
      }
      await tx`
        insert into tenant.site_approvals
          (tenant_id, id, site_id, version_id, decision, purpose, sha256, user_id)
        values (${tenantId}::uuid, ${yes}::uuid, ${siteId}::uuid, ${live}::uuid, 'yes', 'go_live',
                ${hashOf(shown)}, ${randomUUID()}::uuid)`;
      await tx`
        update tenant.sites set status = 'live', live_approval_id = ${yes}::uuid
         where tenant_id = ${tenantId}::uuid and id = ${siteId}::uuid`;
      if (!held) return;
      await tx`
        insert into tenant.site_flags (tenant_id, id, site_id, version_id, codes, source)
        values (${tenantId}::uuid, ${randomUUID()}::uuid, ${siteId}::uuid, ${waits}::uuid,
                array['asks_for_secrets_0000000a'], 'saved')`;
    }),
  );
  await asMigrator(async (sql) => {
    await sql`
      insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
      values (${address}, ${tenantId}::uuid, ${siteId}::uuid, 'subdomain', 'active', now())`;
    // As the worker writes it after an event; rows make none.
    await sql`
      insert into platform.site_states (tenant_id, site_id, status, flagged, live_at, read_at)
      values (${tenantId}::uuid, ${siteId}::uuid, 'live', ${held !== undefined}, now(), now())`;
  });
  return siteId;
}

/** Gives the workspace the example website `restaurant`, online and called `name`. */
export async function seedSite(
  subdomain: string,
  name: string,
): Promise<{ siteId: string; address: string }> {
  const doc = EXAMPLE_SITES.find(({ key }) => key === 'restaurant')?.doc;
  if (!doc) throw new Error('e2e/db.ts: there is no example "restaurant"');
  const address = `r${randomUUID().slice(-12)}.${sitesDomain()}`;
  return { siteId: await putSite(await tenantIdOf(subdomain), name, address, [doc]), address };
}

/** Whether the websites of all companies are on. */
export async function sitesAreOn(): Promise<boolean> {
  return asMigrator(async (sql) => {
    const [row] = await sql<{ on: boolean }[]>`select "on" from platform.site_switch where id = 1`;
    return row?.on === true;
  });
}

/** Puts the switch of all websites back to where every run begins: on, and turned by nobody. */
export async function turnSitesOn(): Promise<void> {
  await asMigrator(async (sql) => {
    await sql`
      update platform.site_switch set "on" = true, changed_at = now(), changed_by = null
       where id = 1 and (not "on" or changed_by is not null)`;
  });
}

/**
 * Takes the website called `name` out of the workspace again, with its versions, decisions, private
 * links, pictures, visits and address, and the uploads called `upload`: no procedure deletes a website.
 * Nothing happens when there is none.
 */
export async function removeSite(subdomain: string, name: string, upload: string): Promise<void> {
  const tenantId = await tenantIdOf(subdomain);
  const siteIds = await withSql('MIGRATOR_TENANT_DATABASE_URL', (sql) =>
    sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      const sites = await tx<{ id: string }[]>`
        select id::text as id from tenant.sites
         where tenant_id = ${tenantId}::uuid and name = ${name} for update`;
      const ids = sites.map(({ id }) => id);
      await tx`
        delete from tenant.file_objects f
         where f.tenant_id = ${tenantId}::uuid
           and (f.name = ${upload} or f.id in (
             select (s ->> 'fileId')::uuid
               from tenant.site_images i, jsonb_array_elements(i.sizes) s
              where i.tenant_id = f.tenant_id and i.site_id = any(${ids}::uuid[])))`;
      await tx`
        delete from tenant.site_previews p using tenant.site_versions v
         where p.tenant_id = ${tenantId}::uuid and v.tenant_id = p.tenant_id
           and v.id = p.version_id and v.site_id = any(${ids}::uuid[])`;
      await tx`
        delete from tenant.site_outcomes
         where tenant_id = ${tenantId}::uuid and site_id = any(${ids}::uuid[])`;
      // In the order of the foreign keys.
      const tables = ['site_images', 'site_flags', 'site_approvals', 'site_versions'];
      for (const table of [...VISIT_TABLES, ...tables]) {
        await tx`
          delete from ${tx(`tenant.${table}`)}
           where tenant_id = ${tenantId}::uuid and site_id = any(${ids}::uuid[])`;
      }
      await tx`
        delete from tenant.sites
         where tenant_id = ${tenantId}::uuid and id = any(${ids}::uuid[])`;
      return ids;
    }),
  );
  await asMigrator(async (sql) => {
    await sql`
      delete from platform.site_domains
       where tenant_id = ${tenantId}::uuid and site_id = any(${siteIds}::uuid[])`;
    // After its names: the site app, which still has numbers to write, writes those of a name alone.
    await sql`
      delete from platform.site_measures
       where tenant_id = ${tenantId}::uuid and site_id = any(${siteIds}::uuid[])`;
    // The worker's copy of it in the list of staff.
    await sql`
      delete from platform.site_states
       where tenant_id = ${tenantId}::uuid and site_id = any(${siteIds}::uuid[])`;
    await sql`
      delete from platform.site_reports
       where tenant_id = ${tenantId}::uuid and site_id = any(${siteIds}::uuid[])`;
  });
}

/** What visitors reported of a website, as it is stored. */
export async function siteReports(subdomain: string, siteId: string): Promise<unknown[]> {
  const tenantId = await tenantIdOf(subdomain);
  return asMigrator(async (sql) => [
    ...(await sql`
        select version_id::text as "versionId", private, page, reason, text, email
          from platform.site_reports
         where tenant_id = ${tenantId}::uuid and site_id = ${siteId}::uuid`),
  ]);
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
