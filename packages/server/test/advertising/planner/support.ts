// Rows of the knowledge base that the planner reads and that no store function writes: the
// website of a tenant, the pages the crawler read of it, and facts that came from the website.
import { createHash } from 'node:crypto';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { BusinessFact } from '../../../src/advertising/planner/knowledge.ts';
import { inChange } from '../../knowledge/support.ts';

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
