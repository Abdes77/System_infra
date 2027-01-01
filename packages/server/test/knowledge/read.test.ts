// `readKnowledge` (TWS5S05; Q45.503, Q45.504) against the real database: every reader at every
// setting for every kind of ask, two tenants, the limits and orders, `withheld` and `revision`
// change by change, the number of queries, forged readers and the feature that is off.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UnknownKnowledgeReaderError } from '../../src/knowledge/errors.ts';
import * as door from '../../src/knowledge/index.ts';
import { archiveItem, createItem, pinItem, updateItem } from '../../src/knowledge/items.ts';
import { mayLeaveAt } from '../../src/knowledge/may-leave.ts';
import { saveProfile } from '../../src/knowledge/profile.ts';
import {
  type KnowledgeAnswer,
  type KnowledgeAsk,
  readHooks,
  readKnowledge,
} from '../../src/knowledge/read.ts';
import {
  assistantReader,
  KNOWLEDGE_READERS,
  type KnowledgeReader,
  replyReader,
  searchReader,
} from '../../src/knowledge/readers.ts';
import { coreFacts, retrieveKnowledge } from '../../src/knowledge/retrieve.ts';
import type { AiSends } from '../../src/knowledge/settings.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { FACTS, QUESTIONS } from './retrieval-set.ts';
import {
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  rows,
  type SeedFact,
  seedFacts,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SENDS: readonly AiSends[] = ['off', 'public', 'all'];
const HEX = /^[0-9a-f]{64}$/;

// ---------- the world ----------

const fact = (
  category: SeedFact['category'],
  title: string,
  content: string,
  more: Partial<SeedFact> = {},
): SeedFact => ({ category, title, content, origin: 'manual', ...more });
const internal = { audience: 'internal' } as const;

/** Facts of both audiences in core and other categories, pinned and archived ones. */
const WORLD: readonly SeedFact[] = [
  fact('services', 'Repairs', 'We repair any roof.', { origin: 'import' }),
  fact('services', 'Crews', 'Each roof has a crew of four.', { position: 1, ...internal }),
  fact('services', 'Thatching', 'A thatched roof, no longer offered.', { archived: true }),
  fact('services', 'Subcontractor', 'Did one roof badly.', { archived: true, ...internal }),
  fact('hours', 'Opening', 'Open until five.', { origin: 'website' }),
  fact('hours', 'Alarm', 'The alarm goes on at six.', internal),
  fact('team', 'Promise', 'We call back the same day.', { origin: 'answer', pinned: true }),
  fact('team', 'Payday', 'The salary is paid on Friday.', {
    position: 1,
    pinned: true,
    ...internal,
  }),
  fact('team', 'Founder', 'Retired.', { pinned: true, archived: true }),
  fact('pricing', 'Fee', 'An inspection is 149.', { origin: 'file' }),
  fact('pricing', 'Floor', 'Never go below 99.', { position: 1, ...internal }),
  fact('faq', 'Skylights', 'We fit a window in a roof.', { position: 1, origin: 'public' }),
  fact('faq', 'Margin', 'A roof earns the salary of a week.', internal),
];

/** Per ask the titles a reader of public facts and a reader of all facts gets, in order. */
const ASKS: readonly [string, KnowledgeAsk, string[], string[]][] = [
  ['nothing', {}, [], []],
  [
    'core',
    { core: true, limit: 1 },
    ['Repairs', 'Opening', 'Promise'],
    ['Repairs', 'Crews', 'Alarm', 'Opening', 'Promise', 'Payday'],
  ],
  [
    'a word',
    { query: 'the ROOF!' },
    ['Repairs', 'Skylights'],
    ['Repairs', 'Crews', 'Margin', 'Skylights'],
  ],
  ['a word only internal facts have', { query: 'salary' }, [], ['Payday', 'Margin']],
  ['an asked category', { query: 'what does it cost' }, ['Fee'], ['Fee', 'Floor']],
  ['a limit', { query: 'roof', limit: 1 }, ['Repairs'], ['Repairs']],
  ['a limit below one', { query: 'roof', limit: -3 }, ['Repairs'], ['Repairs']],
  [
    'a word within categories',
    { query: 'roof', categories: ['faq', 'nonsense'] },
    ['Skylights'],
    ['Margin', 'Skylights'],
  ],
  ['an asked category outside the given ones', { query: 'the cost', categories: ['faq'] }, [], []],
  ['a word within no category', { query: 'roof cost', categories: [] }, [], []],
  ['a word within an unknown category', { query: 'roof', categories: ['nonsense'] }, [], []],
  ['no word worth a search', { query: ' & | the !', categories: ['faq'] }, [], []],
  [
    'categories',
    { categories: ['faq', 'nonsense', 'pricing'] },
    ['Fee', 'Skylights'],
    ['Fee', 'Floor', 'Margin', 'Skylights'],
  ],
  [
    'categories and a limit',
    { categories: ['faq', 'pricing'], limit: 2 },
    ['Fee', 'Skylights'],
    ['Fee', 'Floor'],
  ],
  ['no category', { categories: [] }, [], []],
  ['an unknown category', { categories: ['nonsense'] }, [], []],
  [
    'core and a word',
    { core: true, query: 'roof' },
    ['Repairs', 'Opening', 'Promise', 'Skylights'],
    ['Repairs', 'Crews', 'Alarm', 'Opening', 'Promise', 'Payday', 'Margin', 'Skylights'],
  ],
  [
    'core and categories',
    { core: true, categories: ['pricing', 'team'] },
    ['Repairs', 'Opening', 'Promise', 'Fee'],
    ['Repairs', 'Crews', 'Alarm', 'Opening', 'Promise', 'Payday', 'Fee', 'Floor'],
  ],
  [
    'everything at once',
    { core: true, query: 'roof', categories: ['faq'], profile: true, images: true, website: true },
    ['Repairs', 'Opening', 'Promise', 'Skylights'],
    ['Repairs', 'Crews', 'Alarm', 'Opening', 'Promise', 'Payday', 'Margin', 'Skylights'],
  ],
];
/** The active facts of `WORLD`, and how many of them are internal. */
const ACTIVE = 10;
const ACTIVE_INTERNAL = 5;

/** The other tenant's facts: the same words, other titles. */
const OTHER: readonly SeedFact[] = [
  fact('hours', 'Other hours', 'The roof shop is open.'),
  fact('faq', 'Other secret', 'A roof and a salary.', internal),
];

const AT = '2026-12-01T08:00:00.000Z';
const SITE = 'https://example.test';

/** A picture of the tenant; `n` makes its file its own. */
async function addImage(
  t: KnowledgeTenant,
  n: number,
  more: { role?: string; width?: number; hidden?: boolean; pageUrl?: string } = {},
): Promise<string> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256,
         width, height, role, alt, hidden)
       values ($1::uuid, $2::uuid, 'website', $3, $4, $5, $6, 10, $7, 'A picture', $8)`,
      [
        tx.tenantId,
        id,
        more.pageUrl ?? null,
        `images/${n}`,
        n.toString(16).padStart(64, '0'),
        more.width ?? 10,
        more.role ?? 'photo',
        more.hidden ?? false,
      ],
    ),
  );
  return id;
}

/** A website of the tenant, added `days` ago, with its pages. */
async function addSite(
  t: KnowledgeTenant,
  host: string,
  days: number,
  pages: readonly (readonly [string, string])[],
): Promise<string> {
  const id = newId();
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host, created_at)
       values ($1::uuid, $2::uuid, $3, $4, now() - make_interval(days => $5::int))`,
      [tx.tenantId, id, `https://${host}/`, host, days],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state)
       select $1::uuid, $2::uuid, encode(sha256(convert_to(p.url, 'UTF8')), 'hex'), p.url, p.state
         from unnest($3::text[], $4::text[]) as p(url, state)`,
      [tx.tenantId, id, pages.map(([url]) => url), pages.map(([, state]) => state)],
    );
  });
  return id;
}

/** Runs a change of the tenant's rows as plain SQL (`$1` is the tenant id). */
const run = (t: KnowledgeTenant, sql: string, params: unknown[] = []) =>
  inChange(t.db, (tx) => tx.query(sql, [tx.tenantId, ...params]));

/** Sets `ai.sends` of the tenant. */
const setSends = (t: KnowledgeTenant, value: AiSends) =>
  run(
    t,
    `insert into tenant.module_settings (tenant_id, module, key, value)
     values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb)
     on conflict (tenant_id, module, key) do update set value = excluded.value, cleared_at = null`,
    [JSON.stringify(value)],
  );

const titles = (answer: KnowledgeAnswer) => answer.facts.map((f) => f.title);

let a: KnowledgeTenant;
let b: KnowledgeTenant;
/** Many facts, pictures and pages. */
let big: KnowledgeTenant;
/** The retrieval set, every fact public. */
let old: KnowledgeTenant;
let ids: string[];
let images: { logo: string; wide: string; twins: string[]; hidden: string };

beforeAll(async () => {
  [a, b, big, old] = await Promise.all([
    knowledgeTenant('knra'),
    knowledgeTenant('knrb'),
    knowledgeTenant('knrc'),
    knowledgeTenant('knrd'),
  ]);
  ids = await seedFacts(a, WORLD);
  await seedFacts(b, OTHER);
  await seedFacts(old, FACTS);
  await seedFacts(big, [
    ...Array.from({ length: 70 }, (_, i) =>
      fact('services', `Service ${i}`, 'Some work.', { position: i }),
    ),
    ...Array.from({ length: 65 }, (_, i) =>
      fact('faq', `Secret ${i}`, 'Zinc zinc zinc.', { pinned: true, ...internal }),
    ),
    ...Array.from({ length: 65 }, (_, i) =>
      fact('pricing', `Cost ${i}`, 'Zinc zinc zinc.', { ...internal }),
    ),
    ...Array.from({ length: 25 }, (_, i) =>
      fact('pricing', `Price ${i}`, 'Zinc.', { position: 1 + i }),
    ),
    fact('other', 'Pinned', 'Always there.', { pinned: true }),
  ]);
  // The website fact of `WORLD` was read at a time and edited by a person.
  await run(
    a,
    `update tenant.knowledge_items set taken_at = $3::timestamptz, edited_by = $4::uuid
      where tenant_id = $1::uuid and id = $2::uuid`,
    [ids[4], AT, a.userId],
  );

  const wide = await addImage(a, 1, { width: 500 });
  const twins = [await addImage(a, 2), await addImage(a, 3)].sort();
  const logo = await addImage(a, 4, { role: 'logo', width: 1, pageUrl: `${SITE}/` });
  const hidden = await addImage(a, 5, { role: 'logo', hidden: true });
  images = { logo, wide, twins, hidden };
  await saveProfile(a.db, a.actor(), {
    phone: { value: '+1 555 010 0100', from: 'website', url: SITE, at: AT },
    email: { value: null, from: 'person' },
    logoId: { value: logo, from: 'person', at: AT },
  });
  await addSite(a, 'newer.test', 1, [['https://newer.test/', 'read']]);
  await addSite(a, 'example.test', 9, [
    [`${SITE}/services/roofs`, 'read'],
    [`${SITE}/b`, 'unchanged'],
    [`${SITE}/`, 'read'],
    [`${SITE}/a?page=a-long-query`, 'read'],
    [`${SITE}/queued`, 'queued'],
    [`${SITE}/failed`, 'failed'],
    [`${SITE}/private`, 'disallowed'],
    [`${SITE}/away`, 'off_site'],
    ['http://example.test/plain', 'read'],
  ]);

  await run(
    big,
    `insert into tenant.knowledge_images (tenant_id, id, source, object_key, sha256, width, height,
       role)
     select $1::uuid, gen_random_uuid(), 'file', 'images/' || n, lpad(to_hex(n), 64, '0'), n, 1,
            'photo'
       from generate_series(1, 103) as n`,
  );
  await addSite(
    big,
    'big.test',
    1,
    Array.from({ length: 205 }, (_, i) => [`https://big.test/${'x'.repeat(i)}`, 'read'] as const),
  );
}, 90_000);

afterEach(() => {
  readHooks.runtime = null;
});

// ---------- who gets what ----------

describe('every reader at every setting', () => {
  it.each(SENDS)('gets at %s what it may have, for every ask', async (sends) => {
    await setSends(a, sends);
    await setSends(b, sends);
    for (const reader of KNOWLEDGE_READERS) {
      const may = mayLeaveAt(sends, reader);
      const withheld = { nothing: ACTIVE, public: ACTIVE_INTERNAL, all: 0 }[may];
      const revisions = new Set<string>();
      for (const [name, ask, forPublic, forAll] of ASKS) {
        const answer = await readKnowledge(a.db, reader, ask);
        const where = `${reader.key}: ${name}`;
        expect(titles(answer), where).toEqual({ nothing: [], public: forPublic, all: forAll }[may]);
        // The same number whatever was asked, also for a word only an internal fact has.
        expect(answer.withheld, where).toBe(withheld);
        revisions.add(answer.revision);
        if (may === 'nothing' || ask.profile !== true) {
          expect(answer, where).toMatchObject({
            profile: null,
            images: [],
            website: null,
            pages: [],
          });
        } else {
          expect(answer.profile?.phone?.value, where).toBe('+1 555 010 0100');
          expect([answer.images.length, answer.pages.length], where).toEqual([4, 4]);
          expect(answer.website, where).toEqual({ url: `${SITE}/`, host: 'example.test' });
        }
      }
      expect([...revisions], `${reader.key}: one revision for every ask`).toEqual([
        expect.stringMatching(HEX),
      ]);

      const other = await readKnowledge(b.db, reader, { core: true, query: 'roof salary' });
      expect(titles(other), `${reader.key}: the other tenant`).toEqual(
        { nothing: [], public: ['Other hours'], all: ['Other hours', 'Other secret'] }[may],
      );
      expect(other.withheld).toBe({ nothing: 2, public: 1, all: 0 }[may]);
      expect(revisions.has(other.revision)).toBe(may === 'nothing');
    }
  });
});

describe('the answer', () => {
  beforeAll(() => setSends(a, 'public'));

  it('holds the fields of the contract and no other', async () => {
    const answer = await readKnowledge(a.db, replyReader, { core: true });
    expect(answer.facts).toStrictEqual([
      {
        id: ids[0],
        category: 'services',
        title: 'Repairs',
        content: 'We repair any roof.',
        origin: 'import',
        byPerson: false,
        pinned: false,
        sourceUrl: null,
        takenAt: null,
      },
      {
        id: ids[4],
        category: 'hours',
        title: 'Opening',
        content: 'Open until five.',
        origin: 'website',
        byPerson: true,
        pinned: false,
        sourceUrl: `${SITE}/`,
        takenAt: AT,
      },
      {
        id: ids[6],
        category: 'team',
        title: 'Promise',
        content: 'We call back the same day.',
        origin: 'answer',
        byPerson: true,
        pinned: true,
        sourceUrl: null,
        takenAt: null,
      },
    ]);
    expect(Object.keys(answer).sort()).toEqual(
      ['facts', 'images', 'pages', 'profile', 'revision', 'website', 'withheld'].sort(),
    );
  });

  it('says of every origin whether a person wrote the fact', async () => {
    const { facts } = await readKnowledge(a.db, searchReader, { categories: ['faq', 'pricing'] });
    expect(facts.map((f) => [f.origin, f.byPerson])).toEqual([
      ['file', false],
      ['manual', true],
      ['manual', true],
      ['public', false],
    ]);
  });

  it('gives the profile without cleared fields and without a logo that is hidden or gone', async () => {
    const read = async () => (await readKnowledge(a.db, replyReader, { profile: true })).profile;
    const phone = { value: '+1 555 010 0100', from: 'website', url: `${SITE}/`, at: AT };
    const logoId = { value: images.logo, from: 'person', url: null, at: AT };
    expect(await read()).toEqual({ phone, logoId });
    const hide = (hidden: boolean) =>
      run(
        a,
        'update tenant.knowledge_images set hidden = $3 where tenant_id = $1::uuid and id = $2::uuid',
        [images.logo, hidden],
      );
    await hide(true);
    expect(await read()).toStrictEqual({ phone });
    await hide(false);
    await saveProfile(a.db, a.actor(), { logoId: { value: newId(), from: 'person' } });
    expect(await read()).toStrictEqual({ phone });
    await saveProfile(a.db, a.actor(), { logoId: { value: images.logo, from: 'person', at: AT } });
    expect((await readKnowledge(b.db, replyReader, { profile: true })).profile).toEqual({});
  });

  it('gives the pictures: the logo first, then the larger ones, never a hidden one', async () => {
    const answer = await readKnowledge(a.db, replyReader, { images: true });
    expect(answer.images.map((i) => i.id)).toEqual([images.logo, images.wide, ...images.twins]);
    expect(answer.images[0]).toStrictEqual({
      id: images.logo,
      source: 'website',
      pageUrl: `${SITE}/`,
      objectKey: 'images/4',
      sha256: '4'.padStart(64, '0'),
      width: 1,
      height: 10,
      role: 'logo',
      alt: 'A picture',
    });
    expect(answer).toMatchObject({ facts: [], profile: null, website: null, pages: [] });
  });

  it('gives the oldest website and its pages that were read, the shortest path first', async () => {
    const answer = await readKnowledge(a.db, replyReader, { website: true });
    expect(answer.website).toStrictEqual({ url: `${SITE}/`, host: 'example.test' });
    expect(answer.pages).toStrictEqual([
      { url: `${SITE}/` },
      { url: `${SITE}/a?page=a-long-query` },
      { url: `${SITE}/b` },
      { url: `${SITE}/services/roofs` },
    ]);
    expect(answer).toMatchObject({ facts: [], profile: null, images: [] });
    expect(await readKnowledge(b.db, replyReader, { website: true })).toMatchObject({
      website: null,
      pages: [],
    });
  });
});

describe('the limits', () => {
  it('core holds 60 facts, the pinned ones kept first; internal ones take no place', async () => {
    const got = titles(await readKnowledge(big.db, replyReader, { core: true }));
    expect(got).toEqual([...Array.from({ length: 59 }, (_, i) => `Service ${i}`), 'Pinned']);
    const all = titles(await readKnowledge(big.db, searchReader, { core: true }));
    expect(all).toHaveLength(60);
    expect(all.every((title) => title.startsWith('Secret') || title === 'Pinned')).toBe(true);
  });

  it('a search holds 8, at most 20 facts; internal ones change neither places nor order', async () => {
    const search = async (query: string, limit?: number) =>
      titles(
        await readKnowledge(big.db, replyReader, {
          query,
          ...(limit === undefined ? {} : { limit }),
        }),
      );
    const prices = (n: number) => Array.from({ length: n }, (_, i) => `Price ${i}`);
    expect(await search('zinc')).toEqual(prices(8));
    expect(await search('zinc', Number.NaN)).toEqual(prices(8));
    expect(await search('zinc', 3.9)).toEqual(prices(3));
    expect(await search('zinc', 99)).toEqual(prices(20));
    // By the asked category alone: six facts of it, though internal ones stand before them.
    expect(await search('how much')).toEqual(prices(6));
    expect(await search(`${' '.repeat(4000)}zinc`)).toEqual([]);
  });

  it('categories hold every fact, or as many as the limit says', async () => {
    const read = (limit?: number) =>
      readKnowledge(big.db, searchReader, {
        categories: ['services', 'faq', 'pricing', 'other'],
        ...(limit === undefined ? {} : { limit }),
      });
    expect((await read()).facts).toHaveLength(226);
    expect((await read(9_999)).facts).toHaveLength(226);
    expect(titles(await read(2))).toEqual(['Service 0', 'Service 1']);
  });

  it('100 pictures and 200 pages', async () => {
    const answer = await readKnowledge(big.db, replyReader, { images: true, website: true });
    expect(answer.images.map((i) => i.width)).toEqual(
      Array.from({ length: 100 }, (_, i) => 103 - i),
    );
    expect(answer.pages.map((p) => p.url.length)).toEqual(
      Array.from({ length: 200 }, (_, i) => 'https://big.test/'.length + i),
    );
  });
});

describe('the order of origins', () => {
  // Seeded public first: positions and ids alone would give public, website, manual.
  const three = (category: SeedFact['category'], content: string): SeedFact[] => [
    fact(category, 'Said by others', content, { origin: 'public', position: 0 }),
    fact(category, 'On the website', content, { origin: 'website', position: 1 }),
    fact(category, 'Said ourselves', content, { position: 2 }),
  ];
  const OWN_FIRST = ['Said ourselves', 'On the website', 'Said by others'];
  const own = (category: SeedFact['category'], n: number): SeedFact[] =>
    Array.from({ length: n }, (_, i) =>
      fact(category, `Own ${i}`, 'Some words.', { position: 2 + i }),
    );

  /** One fact of each origin in three categories. */
  let small: KnowledgeTenant;
  /** One fact more than the core holds, and one more than an asked category gives. */
  let full: KnowledgeTenant;

  beforeAll(async () => {
    [small, full] = await Promise.all([knowledgeTenant('knre'), knowledgeTenant('knrf')]);
    await seedFacts(small, [
      ...three('services', 'Some work.'),
      ...three('hours', 'Some words.'),
      ...three('faq', 'Zinc gutters.'),
    ]);
    await seedFacts(full, [
      ...three('services', 'Some work.').slice(0, 2),
      ...own('services', 59),
      ...three('financing', 'Some words.').slice(0, 2),
      ...own('financing', 5),
    ]);
  });

  const read = async (t: KnowledgeTenant, ask: KnowledgeAsk) =>
    titles(await readKnowledge(t.db, replyReader, ask));

  it('orders the core facts, the asked categories and the matches of a tie', async () => {
    expect(await read(small, { core: true })).toEqual([...OWN_FIRST, ...OWN_FIRST]);
    expect(await read(small, { categories: ['faq'] })).toEqual(OWN_FIRST);
    expect(await read(small, { query: 'zinc' })).toEqual(OWN_FIRST);
  });

  it('leaves out the public fact at the cut of a limit', async () => {
    const two = OWN_FIRST.slice(0, 2);
    expect(await read(small, { categories: ['faq'], limit: 2 })).toEqual(two);
    expect(await read(small, { query: 'zinc', limit: 2 })).toEqual(two);
    const ownTitles = (n: number) => Array.from({ length: n }, (_, i) => `Own ${i}`);
    // The core holds 60 of 61 facts.
    expect(await read(full, { core: true })).toEqual([...ownTitles(59), 'On the website']);
    // An asked category gives 6 of its 7 facts without a word match.
    expect(await read(full, { query: 'do you finance', limit: 20 })).toEqual([
      ...ownTitles(5),
      'On the website',
    ]);
  });
});

describe('beside the readers of retrieve.ts', () => {
  it('answers the same while every fact is public', async () => {
    const pick = (answer: KnowledgeAnswer) =>
      answer.facts.map(({ id, category, title, content }) => ({ id, category, title, content }));
    const core = await readKnowledge(old.db, replyReader, { core: true });
    expect(
      core.facts.map(({ id, category, title, content, origin, pinned }) => ({
        id,
        category,
        title,
        content,
        origin,
        pinned,
      })),
    ).toEqual(await coreFacts(old.tenantId));
    for (const { question } of QUESTIONS) {
      const answer = await readKnowledge(old.db, replyReader, { query: question });
      expect(pick(answer), question).toEqual(await retrieveKnowledge(old.tenantId, question));
    }
  });
});

// ---------- withheld and revision ----------

describe('the revision', () => {
  let t: KnowledgeTenant;
  let facts: Record<'open' | 'shut' | 'closed', string>;
  let picture: string;
  let site: string;

  /** What a public reader and a members' reader see change. */
  const state = async () => {
    const [open, members] = [
      await readKnowledge(t.db, replyReader, {}),
      await readKnowledge(t.db, assistantReader, {}),
    ];
    return { open: open.revision, members: members.revision, withheld: open.withheld };
  };
  const versionOf = async (id: string) =>
    (
      await rows<{ version: number }>(
        t,
        'select version from tenant.knowledge_items where tenant_id = $1::uuid and id = $2::uuid',
        [id],
      )
    )[0]?.version as number;
  const at = async (id: string) => ({ id, expectedVersion: await versionOf(id) });

  beforeAll(async () => {
    t = await knowledgeTenant('knrr');
    const [open, shut, closed] = (await seedFacts(t, [
      fact('hours', 'Open', 'A public fact.'),
      fact('hours', 'Shut', 'An internal fact.', internal),
      fact('hours', 'Closed', 'A second internal fact.', internal),
    ])) as [string, string, string];
    facts = { open, shut, closed };
    await setSends(t, 'all');
    picture = await addImage(t, 1);
    site = await addSite(t, 'first.test', 5, [['https://first.test/', 'read']]);
  }, 60_000);

  const both = { open: true, members: true };
  const membersOnly = { open: false, members: true };
  const none = { open: false, members: false };
  /** Each change, and whether the public and the members' reader get a new revision. */
  const CHANGES: [string, () => Promise<unknown>, typeof both][] = [
    [
      'a new public fact',
      () => createItem(t.db, t.actor(), { category: 'faq', title: 'New', content: 'New.' }),
      both,
    ],
    [
      'an edited public fact',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.open)), content: 'Edited.' }),
      both,
    ],
    [
      'a public fact moved to another place',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.open)), position: 7 }),
      both,
    ],
    [
      'a public fact moved to another category',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.open)), category: 'faq' }),
      both,
    ],
    [
      'a pinned public fact',
      async () => pinItem(t.db, t.actor(), { ...(await at(facts.open)), pinned: true }),
      both,
    ],
    [
      'an archived public fact',
      async () => archiveItem(t.db, t.actor(), { ...(await at(facts.open)), archived: true }),
      both,
    ],
    [
      'an edited archived fact',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.open)), content: 'Unseen.' }),
      none,
    ],
    [
      'a restored public fact',
      async () => archiveItem(t.db, t.actor(), { ...(await at(facts.open)), archived: false }),
      both,
    ],
    [
      'another text under the same version, as after a restore of the tenant',
      () =>
        run(
          t,
          `update tenant.knowledge_items
              set content = 'Other.', updated_at = updated_at + interval '1 microsecond'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [facts.open],
        ),
      both,
    ],
    [
      'a public fact made internal',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.open)), audience: 'internal' }),
      both,
    ],
    [
      'an internal fact made public',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.open)), audience: 'public' }),
      both,
    ],
    [
      'a new internal fact',
      () =>
        createItem(t.db, t.actor(), {
          category: 'faq',
          title: 'Quiet',
          content: 'Quiet.',
          audience: 'internal',
        }),
      membersOnly,
    ],
    [
      'an edited internal fact',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.shut)), content: 'Edited.' }),
      membersOnly,
    ],
    [
      'a pinned internal fact',
      async () => pinItem(t.db, t.actor(), { ...(await at(facts.shut)), pinned: true }),
      membersOnly,
    ],
    [
      'an archived internal fact',
      async () => archiveItem(t.db, t.actor(), { ...(await at(facts.shut)), archived: true }),
      membersOnly,
    ],
    [
      'the first profile',
      () => saveProfile(t.db, t.actor(), { phone: { value: '+1 555 010 0100', from: 'person' } }),
      both,
    ],
    [
      'an edited profile',
      () => saveProfile(t.db, t.actor(), { phone: { value: '+1 555 010 0199', from: 'person' } }),
      both,
    ],
    ['a new picture', () => addImage(t, 2), both],
    ['a new hidden picture', () => addImage(t, 3, { hidden: true }), none],
    [
      'a changed picture',
      () =>
        run(
          t,
          `update tenant.knowledge_images set alt = 'Other', version = version + 1
            where tenant_id = $1::uuid and id = $2::uuid`,
          [picture],
        ),
      both,
    ],
    [
      'a hidden picture',
      () =>
        run(
          t,
          'update tenant.knowledge_images set hidden = true where tenant_id = $1::uuid and id = $2::uuid',
          [picture],
        ),
      both,
    ],
    [
      'a new page that was read',
      () =>
        run(
          t,
          `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state)
           values ($1::uuid, $2::uuid, $3, 'https://first.test/new', 'read')`,
          [site, 'a'.repeat(64)],
        ),
      both,
    ],
    [
      'a page that can no longer be read',
      () =>
        run(
          t,
          `update tenant.knowledge_crawl_pages set state = 'failed'
            where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3`,
          [site, 'a'.repeat(64)],
        ),
      both,
    ],
    ['a second, newer website', () => addSite(t, 'later.test', 1, []), none],
    ['another website in its place', () => addSite(t, 'older.test', 9, []), both],
    ['another website, neither with a page', () => addSite(t, 'oldest.test', 12, []), both],
    ['the setting from all to public', () => setSends(t, 'public'), membersOnly],
    ['the setting from public to all', () => setSends(t, 'all'), membersOnly],
    ['the setting from all to off', () => setSends(t, 'off'), both],
    [
      'an edited fact while nothing leaves',
      async () => updateItem(t.db, t.actor(), { ...(await at(facts.open)), content: 'Again.' }),
      none,
    ],
    ['the setting from off to public', () => setSends(t, 'public'), both],
  ];

  // In order: each change starts from what the one before it left.
  it.each(CHANGES)('after %s', async (_name, change, expected) => {
    const before = await state();
    expect(await state()).toEqual(before);
    await change();
    const after = await state();
    expect({
      open: after.open !== before.open,
      members: after.members !== before.members,
    }).toEqual(expected);
  });

  it('is one fixed value when nothing is given, whatever the tenant and the reason', async () => {
    const on = await readKnowledge(t.db, replyReader, {});
    await setSends(t, 'off');
    await setSends(b, 'off');
    const mine = await readKnowledge(t.db, assistantReader, {});
    const theirs = await readKnowledge(b.db, replyReader, { core: true });
    readHooks.runtime = { get: async () => null };
    const off = await readKnowledge(t.db, searchReader, { core: true });
    expect(mine.revision).toBe(theirs.revision);
    expect(off.revision).toBe(mine.revision);
    expect(on.revision).not.toBe(mine.revision);
  });

  it('withheld follows the internal facts, not the question', async () => {
    await setSends(t, 'public');
    const ask = async (query: string) => {
      const { withheld, facts: found } = await readKnowledge(t.db, replyReader, { query });
      return [withheld, found.length];
    };
    const { withheld } = await readKnowledge(t.db, replyReader, {});
    expect(await ask('second')).toEqual([withheld, 0]);
    expect(await ask('nowhere')).toEqual([withheld, 0]);
    await archiveItem(t.db, t.actor(), { ...(await at(facts.closed)), archived: true });
    expect(await ask('second')).toEqual([withheld - 1, 0]);
  });
});

// ---------- the way there ----------

/** The tenant's handle, counting transactions and queries. */
function counted(db: TenantDb) {
  const count = { reads: 0, queries: 0 };
  const wrapped: TenantDb = {
    tenantId: db.tenantId,
    read: (fn) => {
      count.reads += 1;
      return db.read((tx) =>
        fn({
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: (sql, params) => {
            count.queries += 1;
            return tx.query(sql, params);
          },
        }),
      );
    },
  };
  return { db: wrapped, count };
}

describe('the way to the database', () => {
  it('is one transaction with at most three queries, and one for an empty ask', async () => {
    await setSends(a, 'all');
    const largest: KnowledgeAsk = {
      core: true,
      query: 'what does a roof cost',
      categories: ['faq', 'pricing'],
      profile: true,
      images: true,
      website: true,
    };
    for (const [ask, queries] of [
      [largest, 3],
      [{}, 1],
      [{ profile: true, website: true }, 1],
      [{ images: true }, 2],
      [{ profile: true, categories: [], query: 'roof' }, 1],
    ] as const) {
      const { db, count } = counted(a.db);
      await readKnowledge(db, assistantReader, ask);
      expect(count).toEqual({ reads: 1, queries });
    }
    await setSends(a, 'off');
    const { db, count } = counted(a.db);
    await readKnowledge(db, assistantReader, largest);
    expect(count).toEqual({ reads: 1, queries: 1 });
  });

  it('is closed to a reader that is not of the list: nothing is read', async () => {
    const get = vi.fn(async () => null);
    readHooks.runtime = { get };
    const { db, count } = counted(a.db);
    for (const forged of [
      { key: 'assistant', speaksTo: 'members', toModel: false },
      { ...searchReader },
      'search',
      undefined,
    ]) {
      await expect(
        readKnowledge(db, forged as KnowledgeReader, { core: true }),
      ).rejects.toBeInstanceOf(UnknownKnowledgeReaderError);
    }
    expect(count).toEqual({ reads: 0, queries: 0 });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ['the feature is off', { features: ['knowledge.crawl'] } as unknown as TenantState],
    ['the tenant is unknown', null],
  ])('is not taken when %s', async (_name, runtime) => {
    const get = vi.fn(async () => runtime);
    readHooks.runtime = { get };
    const { db, count } = counted(a.db);
    for (const reader of KNOWLEDGE_READERS) {
      expect(
        await readKnowledge(db, reader, { core: true, profile: true, images: true, website: true }),
      ).toStrictEqual({
        facts: [],
        profile: null,
        images: [],
        website: null,
        pages: [],
        withheld: 0,
        revision: expect.stringMatching(HEX),
      });
    }
    expect(count).toEqual({ reads: 0, queries: 0 });
    expect(get).toHaveBeenCalledWith(a.tenantId);
  });

  it('is exported with the readers a caller may be, without the list and its tools', () => {
    expect(door).toMatchObject({ readKnowledge, replyReader, assistantReader });
    for (const name of [
      'searchReader',
      'KNOWLEDGE_READERS',
      'defineKnowledgeReader',
      'assertKnowledgeReader',
      'readHooks',
    ]) {
      expect(door).not.toHaveProperty(name);
    }
  });
});
