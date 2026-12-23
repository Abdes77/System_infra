// The one way of the planner to the knowledge base (Q41.1404): facts by category and in display
// order, who wrote them, the website and its pages, the feature key and tenant isolation.
import { createHash } from 'node:crypto';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readBusiness } from '../../../src/advertising/planner/knowledge.ts';
import { archiveItem, createItem } from '../../../src/knowledge/items.ts';
import { inChange, type KnowledgeTenant, knowledgeTenant } from '../../knowledge/support.ts';

const EVERY = ['services', 'hours', 'pricing'];
const NOTHING = { facts: [], website: null, pages: [] };

async function addSourceRow(db: TenantDb, host: string): Promise<string> {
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

async function addPages(db: TenantDb, sourceId: string, pages: [url: string, state: string][]) {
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

/** A fact written by plain SQL, with an origin the store's create never writes. */
async function seedFact(
  t: KnowledgeTenant,
  origin: 'manual' | 'website' | 'import',
  edited: boolean,
  position: number,
): Promise<string> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, key, edited_by, position)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'services', $5, 'Text.', 'a quote', $6,
         $7::uuid, $8)`,
      [
        tx.tenantId,
        id,
        newId(),
        origin,
        `${origin} ${edited}`,
        `key-${id}`,
        edited ? t.userId : null,
        position,
      ],
    ),
  );
  return id;
}

describe('readBusiness', () => {
  let a: KnowledgeTenant;
  let b: KnowledgeTenant;

  beforeAll(async () => {
    a = await knowledgeTenant('adkna');
    b = await knowledgeTenant('adknb');
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });

  it('gives the active facts of the wanted categories in display order, with their words', async () => {
    const t = await knowledgeTenant('adknc');
    const fact = (category: 'services' | 'hours' | 'team', title: string) =>
      createItem(t.db, t.actor(), { category, title, content: `About ${title}.` });
    const hours = await fact('hours', 'Open');
    const first = await fact('services', 'Pipes');
    await fact('team', 'People');
    const second = await fact('services', 'Drains');
    const gone = await fact('services', 'Old');
    await archiveItem(t.db, t.actor(), {
      id: gone.id,
      expectedVersion: gone.version,
      archived: true,
    });

    const found = await readBusiness(t.db, { categories: ['hours', 'services', 'nothing'] });
    expect(found.facts.map((f) => f.id)).toEqual([first.id, second.id, hours.id]);
    expect(found.facts[0]).toEqual({
      id: first.id,
      category: 'services',
      title: 'Pipes',
      content: 'About Pipes.',
      byPerson: true,
    });
    expect(found.website).toBeNull();
    expect(found.pages).toEqual([]);
    expect((await readBusiness(t.db, { categories: ['nothing'] })).facts).toEqual([]);
    expect((await readBusiness(t.db, { categories: [] })).facts).toEqual([]);
    await purgeTenant(t.tenantId);
  });

  it('says a person wrote a fact unless the website brought it and nobody touched it', async () => {
    const t = await knowledgeTenant('adknp');
    const ids = [
      await seedFact(t, 'website', false, 1),
      await seedFact(t, 'website', true, 2),
      await seedFact(t, 'manual', false, 3),
      await seedFact(t, 'manual', true, 4),
      await seedFact(t, 'import', false, 5),
    ];
    const [site, siteEdited, manual, manualEdited, imported] = ids;
    const { facts } = await readBusiness(t.db, { categories: ['services'] });
    // Display order: what a person brought stands before what the website brought.
    expect(facts.map((f) => [f.id, f.byPerson])).toEqual([
      [manual, true],
      [manualEdited, true],
      [imported, true],
      [site, false],
      [siteEdited, true],
    ]);
    await purgeTenant(t.tenantId);
  });

  it('gives the pages read of the source: https, shortest path first, then by address', async () => {
    const sourceId = await addSourceRow(a.db, 'order.example');
    await addPages(a.db, sourceId, [
      ['https://order.example/contact-us', 'read'],
      ['https://order.example/b', 'unchanged'],
      ['https://order.example/a', 'read'],
      ['https://order.example/?page=123456789', 'read'],
      // A longer host does not make a longer path.
      ['https://www.order.example/', 'read'],
      ['https://order.example/q', 'queued'],
      ['https://order.example/d', 'disallowed'],
      ['https://order.example/o', 'off_site'],
      ['https://order.example/f', 'failed'],
      ['http://order.example/h', 'read'],
    ]);
    await addPages(a.db, newId(), [['https://order.example/other-source', 'read']]);

    const found = await readBusiness(a.db, { categories: EVERY });
    expect(found.website).toEqual({ url: 'https://order.example/', host: 'order.example' });
    expect(found.pages).toEqual(
      [
        'https://order.example/?page=123456789',
        'https://www.order.example/',
        'https://order.example/a',
        'https://order.example/b',
        'https://order.example/contact-us',
      ].map((url) => ({ url })),
    );
  });

  it('gives at most 200 pages, the shortest ones', async () => {
    const t = await knowledgeTenant('adknl');
    const sourceId = await addSourceRow(t.db, 'many.example');
    const urls = Array.from(
      { length: 205 },
      (_, i) => `https://many.example/${String(i).padStart(3, '0')}`,
    );
    await addPages(
      t.db,
      sourceId,
      [...urls].reverse().map((url) => [url, 'read']),
    );
    const { pages } = await readBusiness(t.db, { categories: [] });
    expect(pages.map((p) => p.url)).toEqual(urls.slice(0, 200));
    await purgeTenant(t.tenantId);
  });

  it('gives nothing when knowledge.core is off', async () => {
    const off = await createTestTenant();
    const db = getTenantDb(off.tenantId);
    await createItem(db, a.actor(), { category: 'services', title: 'Off', content: 'Off.' });
    await addPages(db, await addSourceRow(db, 'off.example'), [['https://off.example/', 'read']]);
    expect(await readBusiness(db, { categories: EVERY })).toEqual(NOTHING);
    await purgeTenant(off.tenantId);
  });

  it('gives nothing for a tenant whose state is unknown, without reading', async () => {
    const db = { tenantId: newId() } as TenantDb;
    expect(await readBusiness(db, { categories: EVERY })).toEqual(NOTHING);
  });

  it("never gives another tenant's facts, source or pages", async () => {
    const fact = await createItem(b.db, b.actor(), {
      category: 'pricing',
      title: 'Price of B',
      content: 'Only B.',
    });
    await addPages(b.db, await addSourceRow(b.db, 'bee.example'), [
      ['https://bee.example/prices', 'read'],
    ]);
    const mine = await readBusiness(a.db, { categories: EVERY });
    expect(mine.facts.map((f) => f.id)).not.toContain(fact.id);
    expect(mine.website?.host).toBe('order.example');
    expect(mine.pages.filter((p) => p.url.includes('bee.example'))).toEqual([]);
    const theirs = await readBusiness(b.db, { categories: EVERY });
    expect(theirs.facts.map((f) => f.id)).toEqual([fact.id]);
    expect(theirs.pages).toEqual([{ url: 'https://bee.example/prices' }]);
  });
});
