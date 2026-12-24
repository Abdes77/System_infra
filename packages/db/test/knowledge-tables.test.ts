// The tables of the knowledge base (TKNWS03, docs/design/part-37.md section 3 and M3): the three
// tenant tables of migrations 3700 to 3702 and what 4540, 4543 and 4545 to 4548 changed, written as
// erp_client inside a tenant context. Each table takes its factory row, each check refuses a bad
// value, each unique index holds per tenant and not across tenants, and the generated `search` of a
// fact follows its title and content.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const TABLES = ['knowledge_sources', 'knowledge_items', 'knowledge_crawl_pages'];
/** `KNOWLEDGE_CATEGORIES` of `@erp/knowledge` (packages/knowledge/src/categories.ts). */
const CATEGORIES = [
  'services',
  'service_area',
  'hours',
  'licenses',
  'warranties',
  'financing',
  'team',
  'brands',
  'reviews',
  'differentiators',
  'pricing',
  'policies',
  'faq',
  'other',
];
const HEX = 'a'.repeat(64);
const NOT_VALID_AT_FIRST = [
  'knowledge_crawl_pages_found_size',
  'knowledge_crawl_pages_pictures_size',
  'knowledge_items_audience_check',
  'knowledge_items_file_page_check',
  'knowledge_items_origin_check',
  'knowledge_sources_found_by_check',
  'knowledge_sources_kind_check',
];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** A valid website fact of `tenant`. */
const websiteFact = (tenant: string, over: JsonObject = {}): JsonObject =>
  rowOf('knowledge_items', tenant, {
    origin: 'website',
    source_id: newId(),
    quote: 'We repair gas boilers.',
    key: `services:${newId()}`,
    page_url: 'https://example.test/services',
    ...over,
  });

describe('the knowledge tables', () => {
  it('take the factory row of each table as erp_client in a tenant context', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const t of TABLES) out.push(await code(c, t, rowOf(t, tenant)));
        return out;
      });
      expect(got, id).toEqual([1, 1, 1]);
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const t of TABLES) {
          const { text, params } = insertSql(t, rowOf(t, tenant));
          await c.query(text, params);
        }
        const one = async (text: string) => (await c.query(text))[0];
        return {
          source: await one(
            `select kind, status, pages_found, version, crawl_started_at, last_crawl_at,
                    last_error_code, confirmed_at, confirmed_by, found_by, declined_at
               from tenant.knowledge_sources`,
          ),
          item: await one(
            `select source_id, pinned, archived_at, edited_by, position, version, quote, key,
                    audience, taken_at, file_id, file_page
               from tenant.knowledge_items`,
          ),
          page: await one(
            'select state, depth, fetched_at, content_hash, error_code from tenant.knowledge_crawl_pages',
          ),
        };
      });
      expect(rows, id).toEqual({
        source: {
          kind: 'website',
          status: 'idle',
          pages_found: 0,
          version: 1,
          crawl_started_at: null,
          last_crawl_at: null,
          last_error_code: null,
          confirmed_at: null,
          confirmed_by: null,
          found_by: null,
          declined_at: null,
        },
        item: {
          source_id: null,
          pinned: false,
          archived_at: null,
          edited_by: null,
          position: 0,
          version: 1,
          quote: null,
          key: null,
          // The factory row names none of these, as app code older than 4540 and 4545 does.
          audience: 'public',
          taken_at: null,
          file_id: null,
          file_page: null,
        },
        page: { state: 'queued', depth: 0, fetched_at: null, content_hash: null, error_code: null },
      });
    }
  });
});

describe('the checks of the knowledge tables', () => {
  const bad: [string, string, JsonObject][] = [
    ['knowledge_sources', 'an unknown kind', { kind: 'feed' }],
    ['knowledge_sources', 'a url that is not https', { url: 'http://example.test/' }],
    ['knowledge_sources', 'a url of 301 characters', { url: `https://${'u'.repeat(293)}` }],
    ['knowledge_sources', 'a host with upper case', { host: 'Example.test' }],
    ['knowledge_sources', 'an empty host', { host: '' }],
    ['knowledge_sources', 'a host of 254 characters', { host: 'h'.repeat(254) }],
    ['knowledge_sources', 'an unknown status', { status: 'done' }],
    [
      'knowledge_sources',
      'a last_error_code of 65 characters',
      { last_error_code: 'e'.repeat(65) },
    ],
    ['knowledge_sources', 'pages_found below 0', { pages_found: -1 }],
    ['knowledge_sources', 'an unknown found_by', { found_by: 'guess' }],
    ['knowledge_items', 'page 0 of a file', { file_id: newId(), file_page: 0 }],
    ['knowledge_items', 'an unknown origin', { origin: 'crawl' }],
    ['knowledge_items', 'an unknown audience', { audience: 'members' }],
    ['knowledge_items', 'an empty audience', { audience: '' }],
    ['knowledge_items', 'an unknown category', { category: 'prices' }],
    ['knowledge_items', 'an empty title', { title: '' }],
    ['knowledge_items', 'a title of 201 characters', { title: 't'.repeat(201) }],
    ['knowledge_items', 'an empty content', { content: '' }],
    ['knowledge_items', 'a content of 4001 characters', { content: 'c'.repeat(4001) }],
    ['knowledge_items', 'a quote of 501 characters', { quote: 'q'.repeat(501) }],
    ['knowledge_items', 'a page_url of 301 characters', { page_url: 'p'.repeat(301) }],
    ['knowledge_items', 'a key of 161 characters', { key: 'k'.repeat(161) }],
    [
      'knowledge_items',
      'a website fact without a source',
      { origin: 'website', quote: 'q', key: 'k' },
    ],
    [
      'knowledge_items',
      'a website fact without a quote',
      { origin: 'website', source_id: newId(), key: 'k' },
    ],
    [
      'knowledge_items',
      'a website fact without a key',
      { origin: 'website', source_id: newId(), quote: 'q' },
    ],
    ['knowledge_crawl_pages', 'a url_hash of 63 characters', { url_hash: 'a'.repeat(63) }],
    ['knowledge_crawl_pages', 'a url_hash in upper case', { url_hash: 'A'.repeat(64) }],
    ['knowledge_crawl_pages', 'a url_hash that is not hex', { url_hash: 'g'.repeat(64) }],
    ['knowledge_crawl_pages', 'an empty url', { url: '' }],
    ['knowledge_crawl_pages', 'a url of 301 characters', { url: 'u'.repeat(301) }],
    ['knowledge_crawl_pages', 'an unknown state', { state: 'done' }],
    ['knowledge_crawl_pages', 'a depth below 0', { depth: -1 }],
    ['knowledge_crawl_pages', 'a depth of 4', { depth: 4 }],
    ['knowledge_crawl_pages', 'a content_hash that is not hex', { content_hash: 'z'.repeat(64) }],
    ['knowledge_crawl_pages', 'an error_code of 65 characters', { error_code: 'e'.repeat(65) }],
    // As text a JSON string has its two quotes.
    ['knowledge_crawl_pages', 'a found of 65,537 bytes', { found: 'f'.repeat(65535) }],
    ['knowledge_crawl_pages', 'pictures of 32,769 bytes', { pictures: 'p'.repeat(32767) }],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        code(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(CHECK);
    }
  });

  it('refuse a row without a required value', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => [
        await code(c, 'knowledge_sources', rowOf('knowledge_sources', tenant, { url: null })),
        await code(c, 'knowledge_items', rowOf('knowledge_items', tenant, { origin: null })),
        await code(c, 'knowledge_items', rowOf('knowledge_items', tenant, { audience: null })),
        await code(
          c,
          'knowledge_crawl_pages',
          rowOf('knowledge_crawl_pages', tenant, { url: null }),
        ),
      ]);
      expect(got, id).toEqual([NOT_NULL, NOT_NULL, NOT_NULL, NOT_NULL]);
    }
  });

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const done = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        const ok = async (table: string, row: JsonObject) => out.push(await code(c, table, row));
        const source = (over: JsonObject) => rowOf('knowledge_sources', tenant, over);
        for (const status of ['idle', 'queued', 'crawling', 'ready', 'failed']) {
          await ok('knowledge_sources', source({ status }));
        }
        await ok(
          'knowledge_sources',
          source({
            kind: 'website',
            url: `https://${newId()}${'u'.repeat(256)}`,
            host: `${newId()}${'h'.repeat(217)}`,
            last_error_code: 'e'.repeat(64),
            pages_found: 0,
          }),
        );
        await ok('knowledge_sources', source({ host: 'é.example.test' }));
        for (const found_by of ['website', 'tenant', 'search']) {
          await ok(
            'knowledge_sources',
            source({
              kind: 'public_page',
              found_by,
              confirmed_at: '2026-12-23T08:00:00Z',
              confirmed_by: newId(),
              declined_at: '2026-12-23T09:00:00Z',
            }),
          );
        }
        const item = (over: JsonObject) => rowOf('knowledge_items', tenant, over);
        for (const category of CATEGORIES) await ok('knowledge_items', item({ category }));
        for (const origin of ['import', 'file', 'public', 'answer']) {
          await ok('knowledge_items', item({ origin }));
        }
        for (const audience of ['public', 'internal']) {
          await ok('knowledge_items', item({ audience, taken_at: '2026-12-23T08:00:00Z' }));
        }
        await ok('knowledge_items', item({ origin: 'file', file_id: newId(), file_page: 1 }));
        await ok('knowledge_items', websiteFact(tenant));
        await ok(
          'knowledge_items',
          websiteFact(tenant, {
            title: 't'.repeat(200),
            content: 'c'.repeat(4000),
            quote: 'q'.repeat(500),
            page_url: 'p'.repeat(300),
            key: 'k'.repeat(160),
          }),
        );
        await ok('knowledge_items', item({ title: 't', content: 'c' }));
        const page = (over: JsonObject) => rowOf('knowledge_crawl_pages', tenant, over);
        for (const state of ['queued', 'read', 'unchanged', 'disallowed', 'off_site', 'failed']) {
          await ok('knowledge_crawl_pages', page({ state }));
        }
        for (const depth of [0, 3]) await ok('knowledge_crawl_pages', page({ depth }));
        await ok(
          'knowledge_crawl_pages',
          page({ url: 'u'.repeat(300), content_hash: HEX, error_code: 'e'.repeat(64) }),
        );
        await ok('knowledge_crawl_pages', page({ url: 'u' }));
        await ok(
          'knowledge_crawl_pages',
          page({ found: 'f'.repeat(65534), pictures: 'p'.repeat(32766), says: [] }),
        );
        await ok('knowledge_crawl_pages', page({ found: null, pictures: null, says: null }));
        return out;
      });
      expect(done, id).toEqual(done.map(() => 1));
      expect(done.length, id).toBe(10 + CATEGORIES.length + 10 + 6 + 2 + 4);
    }
  });
});

describe('the checks 4540 and 4545 added without a scan', () => {
  it('are validated by 4543 and 4548', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select conname, convalidated from pg_constraint
            where conname = any($1::text[]) order by conname collate "C"`,
          [NOT_VALID_AT_FIRST],
        ),
      );
      expect(rows, id).toEqual(
        NOT_VALID_AT_FIRST.map((conname) => ({ conname, convalidated: true })),
      );
    }
  });
});

describe('the unique indexes of the knowledge tables', () => {
  /** Inserts each row in tenant `a`'s context, then `other` in tenant `b`'s; the codes. */
  const codesOf = async (
    target: Parameters<typeof inTenant>[1],
    a: string,
    table: string,
    rows: JsonObject[],
    b: string,
    other: JsonObject,
  ): Promise<(number | string)[]> => {
    const own = await inTenant('client', target, a, async (c) => {
      const out: (number | string)[] = [];
      for (const row of rows) out.push(await code(c, table, row));
      return out;
    });
    const theirs = await inTenant('client', target, b, (c) => code(c, table, other));
    return [...own, theirs];
  };

  it('refuse a second website with one host of one tenant, not of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { url: 'https://plumber.example.test/', host: 'plumber.example.test' };
      const codes = await codesOf(
        target,
        a,
        'knowledge_sources',
        [
          rowOf('knowledge_sources', a, same),
          rowOf('knowledge_sources', a, { ...same, url: 'https://plumber.example.test/about' }),
          rowOf('knowledge_sources', a, { ...same, host: 'www.plumber.example.test' }),
        ],
        b,
        rowOf('knowledge_sources', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1]);
    }
  });

  it('take two public pages on one host, also the host of the website; refuse one address twice', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const host = 'plumber.example.test';
      const page = { kind: 'public_page', url: `https://${host}/about`, host };
      const codes = await codesOf(
        target,
        a,
        'knowledge_sources',
        [
          rowOf('knowledge_sources', a, { url: `https://${host}/`, host }),
          rowOf('knowledge_sources', a, page),
          rowOf('knowledge_sources', a, { ...page, url: `https://${host}/team` }),
          rowOf('knowledge_sources', a, page),
        ],
        b,
        rowOf('knowledge_sources', b, page),
      );
      expect(codes, id).toEqual([1, 1, 1, UNIQUE, 1]);
    }
  });

  it('refuse a second fact with one key of one source; facts without a key repeat', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { source_id: newId(), key: 'hours:opening-hours' };
      const codes = await codesOf(
        target,
        a,
        'knowledge_items',
        [
          websiteFact(a, same),
          websiteFact(a, { ...same, title: 'Opening hours' }),
          websiteFact(a, { ...same, source_id: newId() }),
          websiteFact(a, { source_id: same.source_id }),
          rowOf('knowledge_items', a),
          rowOf('knowledge_items', a),
        ],
        b,
        websiteFact(b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1, 1, 1, 1]);
    }
  });

  it('refuse a second page with one url hash of one source, not of another or another tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const same = { source_id: newId(), url_hash: HEX };
      const codes = await codesOf(
        target,
        a,
        'knowledge_crawl_pages',
        [
          rowOf('knowledge_crawl_pages', a, same),
          rowOf('knowledge_crawl_pages', a, { ...same, state: 'read' }),
          rowOf('knowledge_crawl_pages', a, { ...same, source_id: newId() }),
        ],
        b,
        rowOf('knowledge_crawl_pages', b, same),
      );
      expect(codes, id).toEqual([1, UNIQUE, 1, 1]);
    }
  });
});

describe('the generated search of a fact', () => {
  it('matches a word of the title and of the content, and follows a change of the content', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const row = rowOf('knowledge_items', tenant, {
          title: 'Boiler Repair',
          content: 'Same-day service in Springfield.',
        });
        const { text, params } = insertSql('knowledge_items', row);
        await c.query(text, params);
        const hits = async (word: string) =>
          Number(
            (
              await c.query(
                `select count(*)::int as n from tenant.knowledge_items
                  where id = $1::uuid and search @@ to_tsquery('simple', $2)`,
                [row.id, word],
              )
            )[0]?.n,
          );
        const before = {
          title: await hits('boiler'),
          content: await hits('springfield'),
          both: await hits('repair & springfield'),
          absent: await hits('shelbyville'),
        };
        await c.query(
          `update tenant.knowledge_items set content = 'Same-day service in Shelbyville.'
            where id = $1::uuid`,
          [row.id],
        );
        const after = {
          title: await hits('boiler'),
          old: await hits('springfield'),
          fresh: await hits('shelbyville'),
        };
        const written = await countOrCode(
          c,
          `with u as (update tenant.knowledge_items set search = to_tsvector('simple', 'x')
             where id = $1::uuid returning 1) select count(*)::int as n from u`,
          [row.id],
        );
        return { before, after, written };
      });
      expect(got, id).toEqual({
        before: { title: 1, content: 1, both: 1, absent: 0 },
        after: { title: 1, old: 0, fresh: 1 },
        // A generated column cannot be written (SQLSTATE 428C9).
        written: '428C9',
      });
    }
  });
});
