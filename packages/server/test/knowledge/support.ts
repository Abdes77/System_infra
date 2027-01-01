// Test support of the knowledge base (track TKNW): a tenant with `knowledge.core` and
// `knowledge.crawl` granted and an administrator acting in it, and readers of the audit rows and
// events the store writes. Rows the store never writes (website facts) are seeded by each test
// with plain SQL through `inChange`.
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { KnowledgeAudience } from '../../src/knowledge/items.ts';
import type { AiSends } from '../../src/knowledge/settings.ts';
import { seedTenant } from '../../src/testing.ts';
import { grantFeatures, inChange, unique } from '../inbox/support.ts';
import type { SetFact } from './retrieval-set.ts';

export { inChange, unique };

export const KNOWLEDGE_FEATURES = ['knowledge.core', 'knowledge.crawl'] as const;

export interface KnowledgeTenant {
  tenantId: string;
  db: TenantDb;
  /** The owner, an administrator of the tenant. */
  userId: string;
  /** The tenant's hostname and the owner's address: what signing in needs. */
  host: string;
  email: string;
  /** The addresses of the further members (no role of their own). */
  memberEmails: string[];
  /** A new actor for the owner (its own request id). */
  actor: () => Actor;
}

/** A new tenant with the knowledge keys granted (they start off). */
export async function knowledgeTenant(prefix = 'kn', members = 0): Promise<KnowledgeTenant> {
  const email = `${unique('o')}@knowledge.test`;
  const memberEmails = Array.from({ length: members }, () => `${unique('m')}@knowledge.test`);
  const tenant = await seedTenant({
    subdomain: unique(prefix),
    plan: 'standard',
    users: [email, ...memberEmails],
  });
  await grantFeatures(tenant.tenantId, KNOWLEDGE_FEATURES);
  const userId = tenant.users[email] as string;
  return {
    tenantId: tenant.tenantId,
    db: getTenantDb(tenant.tenantId),
    userId,
    host: tenant.host,
    email,
    memberEmails,
    actor: () => ({ userId, staffId: null, requestId: `knowledge-test-${newId()}` }),
  };
}

/** Rows of a query in the tenant (`$1` is the tenant id). */
export function rows<R extends Record<string, unknown>>(
  t: KnowledgeTenant,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return t.db.read((tx) => tx.query<R>(sql, [tx.tenantId, ...params]));
}

/** Rows of the tenant as the migrator reads them (audit and outbox are not the app's to read). */
export function asMigrator<R>(
  t: KnowledgeTenant,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const out = (await c.query(sql, [t.tenantId, ...params])) as R[];
    await c.query('commit');
    return out;
  });
}

/**
 * The tenant's rows of these tables as they are now; the answer puts them back in one transaction, as
 * a tenant restore does, and then runs `after` in it.
 */
export async function putBackLater(
  t: Pick<KnowledgeTenant, 'db'>,
  tables: readonly string[],
): Promise<(after?: (tx: TenantWriteTx) => Promise<unknown>) => Promise<void>> {
  const kept = await t.db.read((tx) =>
    Promise.all(
      tables.map(async (table) => {
        const [row] = await tx.query<{ names: string; all: string }>(
          `select (select string_agg(quote_ident(attname), ', ' order by attnum) from pg_attribute
                    where attrelid = 'tenant.${table}'::regclass and attnum > 0 and not attisdropped
                      and attgenerated = '') as names,
                  (select coalesce(jsonb_agg(to_jsonb(r)), '[]')::text from tenant.${table} r
                    where r.tenant_id = $1::uuid) as all`,
          [tx.tenantId],
        );
        return { table, names: row?.names ?? '', all: row?.all ?? '[]' };
      }),
    ),
  );
  return (after) =>
    inChange(t.db, async (tx) => {
      for (const { table, names, all } of kept) {
        await tx.query(`delete from tenant.${table} where tenant_id = $1::uuid`, [tx.tenantId]);
        await tx.query(
          `insert into tenant.${table} (${names})
           select ${names} from jsonb_populate_recordset(null::tenant.${table}, $1::text::jsonb)`,
          [all],
        );
      }
      await after?.(tx);
    });
}

/** Sets `ai.sends` of the tenant as the settings store leaves it. */
export async function setAiSends(t: Pick<KnowledgeTenant, 'db'>, value: AiSends): Promise<void> {
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.module_settings (tenant_id, module, key, value)
       values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb)
       on conflict (tenant_id, module, key)
         do update set value = excluded.value, cleared_at = null`,
      [tx.tenantId, JSON.stringify(value)],
    ),
  );
}

/** A fact to seed; without an audience it is `public`, as the column's default. */
export type SeedFact = SetFact & { audience?: KnowledgeAudience };

/** Inserts facts as rows of the tenant (plain SQL in one change); returns their ids in order. */
export async function seedFacts(
  t: Pick<KnowledgeTenant, 'db'>,
  facts: readonly SeedFact[],
): Promise<string[]> {
  const ids = facts.map(() => newId());
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key, pinned, archived_at, position, audience)
       select $1::uuid, f.id, case when f.origin = 'website' then f.id end, f.origin, f.category,
              f.title, f.content,
              case when f.origin = 'website' then 'a quote from the page' end,
              case when f.origin = 'website' then 'https://example.test/' end,
              case when f.origin = 'website' then 'key-' || f.id::text end,
              f.pinned, case when f.archived then now() end, f.position, f.audience
         from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[],
                     $8::boolean[], $9::int[], $10::text[])
           as f(id, origin, category, title, content, pinned, archived, position, audience)`,
      [
        tx.tenantId,
        ids,
        facts.map((f) => f.origin),
        facts.map((f) => f.category),
        facts.map((f) => f.title),
        facts.map((f) => f.content),
        facts.map((f) => f.pinned === true),
        facts.map((f) => f.archived === true),
        facts.map((f) => f.position ?? 0),
        facts.map((f) => f.audience ?? 'public'),
      ],
    ),
  );
  return ids;
}

/** The audit rows of one fact, oldest first. */
export function auditOf(t: KnowledgeTenant, id: string) {
  return asMigrator<{ action: string; actor_user_id: string | null; detail: unknown }>(
    t,
    `select action, actor_user_id::text, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'knowledge_item' and object_id = $2
      order by at, id`,
    [id],
  );
}

/** The `knowledge.item.changed` events that name one fact. */
export function eventsOf(t: KnowledgeTenant, id: string) {
  return asMigrator<{ payload: unknown }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'knowledge.item.changed' and payload->>'id' = $2`,
    [id],
  );
}
