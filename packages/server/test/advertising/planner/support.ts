// Rows the planner reads and that no store function writes: the website of a tenant, the pages the
// crawler read of it, and facts that came from the website; and a whole invented business.
import { createHash } from 'node:crypto';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { ensureDefaultEntity } from '@erp/records/entities';
import type { BusinessFact } from '../../../src/advertising/planner/knowledge.ts';
import {
  asMigrator,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
} from '../../knowledge/support.ts';
import type { BusinessCase } from './cases/load.ts';

export async function addSourceRow(db: TenantDb, host: string): Promise<string> {
  const id = newId();
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host)
       values ($1::uuid, $2::uuid, $3, $4)`,
      [tx.tenantId, id, `https://${host}/`, host],
    ),
  );
  return id;
}

export async function addPages(
  db: TenantDb,
  sourceId: string,
  pages: [url: string, state: string][],
) {
  await inChange(db, async (tx) => {
    for (const [url, state] of pages) {
      await tx.query(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state)
         values ($1::uuid, $2::uuid, $3, $4, $5)`,
        [tx.tenantId, sourceId, createHash('sha256').update(url).digest('hex'), url, state],
      );
    }
  });
}

/** The facts under their own ids, in the order given; what no person wrote came from the source. */
export async function addFacts(db: TenantDb, sourceId: string, facts: readonly BusinessFact[]) {
  const rows = facts.map((fact, position) => ({
    ...fact,
    origin: fact.byPerson ? 'manual' : 'website',
    position,
  }));
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_items
         (tenant_id, id, source_id, origin, category, title, content, quote, key, position)
       select $1::uuid, f.id, case when f.origin = 'website' then $2::uuid end, f.origin,
              f.category, f.title, f.content,
              case when f.origin = 'website' then 'a quote' end,
              case when f.origin = 'website' then 'key-' || f.id end, f.position
         from jsonb_to_recordset($3::jsonb) as f(id uuid, origin text, category text, title text,
              content text, position int)`,
      [tx.tenantId, sourceId, JSON.stringify(rows)],
    ),
  );
}

/** The case with the ids its facts have in the database, wherever it names one. */
export function withIds(
  one: BusinessCase,
  ids = new Map(one.facts.map(({ id }) => [id, newId()])),
): BusinessCase {
  const idOf = (id: string) => ids.get(id) ?? '';
  const { offer, quotes } = one.expected;
  return {
    ...one,
    facts: one.facts.map((fact) => ({ ...fact, id: idOf(fact.id) })),
    expected: {
      ...one.expected,
      offer: offer && { ...offer, factId: idOf(offer.factId) },
      quotes: quotes.map((quote) => ({ ...quote, factId: idOf(quote.factId) })),
    },
  };
}

export type Stored = Pick<BusinessCase, 'entity' | 'website' | 'pages' | 'facts'> & {
  inboxTrade?: string | null;
};
/** A new tenant with all of it: what it lacks is not stored. The caller purges the tenant. */
export async function storeBusiness(
  prefix: string,
  { entity, website, pages, facts, inboxTrade = null }: Stored,
): Promise<KnowledgeTenant> {
  const t = await knowledgeTenant(prefix);
  const sourceId = website ? await addSourceRow(t.db, new URL(website).hostname) : newId();
  await addPages(
    t.db,
    sourceId,
    pages.map((url) => [url, 'read']),
  );
  await addFacts(t.db, sourceId, facts);
  if (entity) {
    const { id } = await ensureDefaultEntity(t.db, t.actor(), { name: entity.name });
    await asMigrator(
      t,
      `update tenant.legal_entities set name = $3, legal_name = $4, country = $5, address = $6::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id, entity.name, entity.legalName, entity.country, JSON.stringify(entity.address)],
    );
  }
  if (inboxTrade !== null) {
    await inChange(t.db, (tx) =>
      tx.query('insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, $2::jsonb)', [
        tx.tenantId,
        JSON.stringify({ playbook: { trade: inboxTrade } }),
      ]),
    );
  }
  return t;
}
