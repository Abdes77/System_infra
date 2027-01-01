// The one way of the planner to the knowledge base (Q41.1404): facts by category and in display
// order, who wrote them, the website and its pages, the feature key and tenant isolation.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { factsMayLeave, readBusiness } from '../../../src/advertising/planner/knowledge.ts';
import { archiveItem, createItem } from '../../../src/knowledge/items.ts';
import type { AiSends } from '../../../src/knowledge/settings.ts';
import {
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  seedFacts,
  setAiSends,
} from '../../knowledge/support.ts';
import { addPages, addSourceRow } from './support.ts';

const EVERY = ['services', 'hours', 'pricing'];
const NOTHING = { facts: [], website: null, pages: [] };

/** A fact written by plain SQL, with an origin the store's create never writes. */
async function seedFact(
  t: KnowledgeTenant,
  origin: 'manual' | 'website' | 'import' | 'file' | 'public',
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

  it('says a person wrote a fact unless a page brought it and nobody touched it', async () => {
    const t = await knowledgeTenant('adknp');
    const ids = [
      await seedFact(t, 'website', false, 1),
      await seedFact(t, 'website', true, 2),
      await seedFact(t, 'manual', false, 3),
      await seedFact(t, 'manual', true, 4),
      await seedFact(t, 'import', false, 5),
      await seedFact(t, 'file', false, 6),
      await seedFact(t, 'public', false, 7),
    ];
    const [site, siteEdited, manual, manualEdited, imported, file, elsewhere] = ids;
    const { facts } = await readBusiness(t.db, { categories: ['services'] });
    // Display order: what a person brought stands before what the website brought.
    expect(facts.map((f) => [f.id, f.byPerson])).toEqual([
      [manual, true],
      [manualEdited, true],
      [imported, true],
      [file, true],
      [site, false],
      [siteEdited, true],
      // Found on a public page of somebody else.
      [elsewhere, false],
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

  it('gives only what everyone may know, and nothing when nothing may leave for an AI', async () => {
    const t = await knowledgeTenant('adkni');
    await addPages(t.db, await addSourceRow(t.db, 'leave.example'), [
      ['https://leave.example/', 'read'],
    ]);
    const fact = { category: 'services', content: 'Text.', origin: 'manual' } as const;
    const [open] = await seedFacts(t, [
      { ...fact, title: 'For everyone' },
      { ...fact, title: 'For members', audience: 'internal' },
    ]);
    // The default, then every fact for the assistant of members: ads speak to everyone all the same.
    for (const sends of [null, 'all'] as const) {
      if (sends) await setAiSends(t, sends);
      const found = await readBusiness(t.db, { categories: EVERY });
      expect(found.facts.map((f) => f.id)).toEqual([open]);
      expect(found.website?.host).toBe('leave.example');
    }
    await setAiSends(t, 'off');
    expect(await readBusiness(t.db, { categories: EVERY })).toEqual(NOTHING);
    await purgeTenant(t.tenantId);
  });

  it.each([
    [null, true],
    ['public', true],
    ['all', true],
    ['off', false],
    ['some', false],
  ])('says whether facts may leave at all: ai.sends %s, %s', async (sends, leaves) => {
    const t = await knowledgeTenant('adknm');
    // The last one is none of the three words: then nothing leaves.
    if (sends !== null) await setAiSends(t, sends as AiSends);
    expect(await factsMayLeave(t.db)).toBe(leaves);
    await purgeTenant(t.tenantId);
  });

  it('says that none may leave when knowledge.core is off or the tenant is unknown', async () => {
    const off = await createTestTenant();
    const db = getTenantDb(off.tenantId);
    await setAiSends({ db }, 'all');
    expect(await factsMayLeave(db)).toBe(false);
    await purgeTenant(off.tenantId);
    expect(await factsMayLeave({ tenantId: newId() } as TenantDb)).toBe(false);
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
