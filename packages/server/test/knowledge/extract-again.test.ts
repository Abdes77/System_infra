// A page that is read again (TWS11S09d; finding TWS11-S09-1 b): which facts the model is told are
// known, and what the storing does with a fact of the page that is given again. A model that leaves out
// whatever the list names still gives the new price of a page that changed it; a fact that did not
// change stays the one it is, whatever words it is told in; and what a person saw to stays as it is.
import { closeConnections } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { extractHooks } from '../../src/knowledge/extract.ts';
import { archiveItem, updateItem } from '../../src/knowledge/items.ts';
import { MAX_KNOWN_SENT } from '../../src/knowledge/model.ts';
import { requestCrawl } from '../../src/knowledge/sources.ts';
import {
  at,
  auditOf,
  closeSites,
  eventCount,
  type Pages,
  page,
  read,
  readingTenant,
  saysOf,
  serve,
  setSource,
  siteFacts,
  slice,
  website,
} from './reading-support.ts';
import { asMigrator, type KnowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
beforeEach(() => {
  registerServerJobs();
  extractHooks.usage = async () => {};
});
afterEach(async () => {
  extractHooks.ask = null;
  extractHooks.usage = null;
  await closeSites();
});
afterAll(async () => {
  resetJobs();
  configureJobs({});
  await closeJobsHarness();
  await closeConnections();
  vi.resetModules();
});

const FILLER =
  'Example Roofing repairs, replaces and inspects roofs of every kind, from tiles and slate to metal ' +
  'and flat roofs, for farms and housing associations, and gives a written offer before any ' +
  'work starts, whatever the size may be.';
const price = (n: number) => `An inspection costs ${n} dollars for a house.`;
const WARRANTY = 'All new roofs carry a ten year warranty.';
const HOURS = 'The office is open Monday to Friday from eight.';
const AREA = 'We work in the whole of Example County.';

interface Told {
  category: string;
  title: string;
  content: string;
  quote: string;
}
const told = (category: string, title: string, quote: string, content = quote): Told => ({
  category,
  title,
  content,
  quote,
});
const PRICE = (n: number) => told('pricing', 'Inspection', price(n));
const PLAIN = [
  PRICE(90),
  told('warranties', 'Warranty', WARRANTY),
  told('hours', 'Opening hours', HOURS),
];

type Ask = { list: string[]; url: string; text: string };
/** The list of known facts a turn was sent, its page's address, and the page's text. */
function askOf(input: AskModelInput): Ask {
  const user = input.messages.find((m) => m.role === 'user');
  const text = user?.role === 'user' ? String(user.content) : '';
  const [before = '', after = ''] = text.split('<page url="');
  return {
    list: before.split('\n').flatMap((line) => (line.startsWith('- ') ? [line.slice(2)] : [])),
    url: after.slice(0, after.indexOf('"')),
    text: after,
  };
}

/** A model that tells `facts`, as far as their quotes are on the page; answers what it was asked. */
function model(facts: () => readonly Told[], obeys = false): Ask[] {
  const asked: Ask[] = [];
  extractHooks.ask = async (input: AskModelInput): Promise<ModelTurn> => {
    const ask = askOf(input);
    asked.push(ask);
    const given = facts().filter(
      ({ quote, category, title }) =>
        ask.text.includes(quote) && !(obeys && ask.list.includes(`${category}: ${title}`)),
    );
    return {
      text: '',
      toolCalls: [{ id: `call-${asked.length}`, name: 'record_facts', input: { facts: given } }],
      tokens: 5,
    };
  };
  return asked;
}

const jobs = (t: KnowledgeTenant) => runJobsUntilIdle({ tenantIds: [t.tenantId] });
const again = async (t: KnowledgeTenant, source: string) => {
  await requestCrawl(t.db, t.actor(), { id: source });
  await jobs(t);
};
/** Every column of the tenant's facts, oldest first. */
const factRows = (t: KnowledgeTenant) =>
  rows<Record<string, unknown> & { id: string; title: string; content: string }>(
    t,
    `select i.*, i.xmin::text as written from tenant.knowledge_items i
      where tenant_id = $1::uuid order by created_at, position, id`,
  );
const factNamed = async (t: KnowledgeTenant, title: string) => {
  const fact = (await factRows(t)).find((row) => row.title === title);
  if (fact === undefined) throw new Error(`no fact ${title}`);
  return fact as typeof fact & { version: number };
};
const activeTexts = async (t: KnowledgeTenant) =>
  (await factRows(t)).filter((row) => row.archived_at === null).map(({ content }) => content);
/** What the last extraction counted. */
const counted = async (t: KnowledgeTenant) => (await auditOf(t, 'knowledge.item.extract')).at(-1);
/** Audit rows that name one fact. */
const factAudits = async (t: KnowledgeTenant) =>
  Number(
    (
      await asMigrator<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.audit_log
          where tenant_id = $1::uuid and object_kind = 'knowledge_item'`,
      )
    )[0]?.n,
  );

/** A site of one page with these paragraphs, read and its facts stored. */
async function site(facts: () => readonly Told[], paragraphs: string[], obeys = false) {
  const asked = model(facts, obeys);
  const t = await readingTenant();
  const pages: Pages = { '/': page([FILLER, ...paragraphs]) };
  await serve(pages);
  const source = await website(t);
  await jobs(t);
  return {
    t,
    source,
    asked,
    pages,
    /** The page with these paragraphs, read again. */
    shows: async (...now: string[]) => {
      pages['/'] = page([FILLER, ...now]);
      await again(t, source);
    },
  };
}

describe('a page whose price changes, and a model that leaves out what the list names', () => {
  it.each(['extraction', 'end'] as const)(
    'has the new price when the %s comes first',
    async (first) => {
      let now = 90;
      const asked = model(() => [PRICE(now), told('service_area', 'Area', AREA)], true);
      const t = await readingTenant();
      const pages: Pages = {
        '/': page([FILLER, price(90)], ['/about']),
        '/about': page([FILLER, AREA]),
      };
      await serve(pages);
      const source = await website(t);
      await jobs(t);
      expect(await activeTexts(t)).toEqual([price(90), AREA]);
      const { id } = await factNamed(t, 'Inspection');

      now = 120;
      pages['/'] = page([FILLER, price(120)], ['/about']);
      await requestCrawl(t.db, t.actor(), { id: source });
      expect(await slice(t, source, { limits: { slicePages: 1 } })).toEqual({ again: {} });
      expect(await activeTexts(t)).toContain(price(90));
      if (first === 'extraction') {
        // Hold the reading back while the extraction runs: from here on there is always one price.
        await setSource(t, source, `status = 'idle'`);
        await jobs(t);
        expect(await activeTexts(t)).toContain(price(120));
        await setSource(t, source, `status = 'crawling'`);
        await read(t, source);
      } else {
        // The end leaves the old price to the extraction (./archive-gone.test.ts).
        await read(t, source);
        expect(await activeTexts(t)).toContain(price(90));
      }
      await jobs(t);
      expect(asked.at(-1)).toMatchObject({ url: at('/'), list: ['service_area: Area'] });
      expect(await activeTexts(t)).toEqual([price(120), AREA]);
      expect((await factNamed(t, 'Inspection')).id).toBe(id);
      expect(await factRows(t)).toHaveLength(2);
    },
  );

  it('under another title too: the new price is stored before the old one is archived', async () => {
    let facts = [PRICE(90)];
    const { t, source, pages } = await site(() => facts, [price(90)], true);
    facts = [told('pricing', 'What an inspection costs', price(120))];
    pages['/'] = page([FILLER, price(120)], ['/about']);
    pages['/about'] = page([AREA]);
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    await setSource(t, source, `status = 'idle'`);
    await jobs(t);
    expect(await activeTexts(t)).toEqual([price(90), price(120)]);
    await setSource(t, source, `status = 'crawling'`);
    await read(t, source);
    expect(await activeTexts(t)).toEqual([price(120)]);
  });
});

describe('the list of known facts', () => {
  const titles = (asked: Ask[]) => asked.at(-1)?.list;

  it('leaves out what came from the page or what it says, and no fact of another page', async () => {
    const { t, source, asked, pages } = await site(() => [], [WARRANTY, HOURS]);
    expect(titles(asked)).toEqual([]);
    await siteFacts(t, source, [
      { title: 'From here', quote: 'These words are gone now.' },
      // The same page, its address written otherwise.
      { title: 'From here too', quote: 'So are these.', path: '/?utm_source=x' },
      { title: 'Said here', quote: WARRANTY, path: '/about' },
      { title: 'Elsewhere', quote: 'Only the other page says so.', path: '/about' },
      { title: 'A person', quote: null, origin: 'manual', sourceId: null },
      { title: 'Of another source', quote: 'Not on this page.', sourceId: null, origin: 'import' },
      { title: 'Internal', quote: 'Not for everyone here.', path: '/about', audience: 'internal' },
      { title: 'Archived', quote: 'Nobody says this now.', path: '/about', archived: true },
    ]);
    const other = await readingTenant();
    await siteFacts(other, source, [
      { title: 'Of another workspace', quote: null, origin: 'manual', sourceId: null },
    ]);
    pages['/about'] = page(['Only the other page says so.', WARRANTY]);
    pages['/'] = page([FILLER, WARRANTY, AREA], ['/about']);
    await again(t, source);
    expect((await saysOf(t))['/']).toHaveLength(1);
    expect(asked.at(-1)?.url).toBe(at('/'));
    expect(titles(asked)).toEqual([
      'services: Elsewhere',
      'services: A person',
      'services: Of another source',
    ]);
    // Category and title, and nothing else of a fact.
    expect(asked.at(-1)?.text).not.toContain('Only the other page');
  });

  it('is full when there are more than it holds: the next ones take the places', async () => {
    const { t, source, asked, shows } = await site(() => [], [WARRANTY]);
    const made = (n: number, path: string) =>
      Array.from({ length: n }, (_, i) => ({
        title: `${path} ${i}`,
        quote: null,
        path,
        origin: path === '/' ? 'website' : 'manual',
      }));
    await siteFacts(t, source, [
      ...made(5, '/').map((fact) => ({ ...fact, quote: `Said before by page ${fact.title}` })),
      ...made(MAX_KNOWN_SENT + 3, '/about'),
    ]);
    await shows(HOURS);
    expect(titles(asked)).toEqual(
      Array.from({ length: MAX_KNOWN_SENT }, (_, i) => `services: /about ${i}`),
    );
  });

  it('of a page read for the first time names all there is', async () => {
    const { t, source, asked, pages } = await site(() => PLAIN, [price(90), WARRANTY]);
    pages['/'] = page([FILLER, price(90), WARRANTY], ['/about']);
    pages['/about'] = page([FILLER, AREA]);
    await again(t, source);
    const about = asked.filter(({ url }) => url === at('/about'));
    expect(about.map(({ list }) => list)).toEqual([
      ['pricing: Inspection', 'warranties: Warranty'],
    ]);
  });
});

describe('a fact of the page that is given again', () => {
  const PARAGRAPHS = [price(90), WARRANTY, HOURS];

  it('word for word: nothing is written of it', async () => {
    const { t, asked, shows } = await site(() => PLAIN, PARAGRAPHS);
    const before = await factRows(t);
    expect(before).toHaveLength(3);
    const [events, audits] = [await eventCount(t, 'knowledge.item.changed'), await factAudits(t)];
    await shows(...PARAGRAPHS, AREA);
    expect(asked.at(-1)?.list).toEqual([]);
    expect(await factRows(t)).toEqual(before);
    expect(await counted(t)).toMatchObject({ created: 0, updated: 0, unchanged: 3, kept: 0 });
    expect(await eventCount(t, 'knowledge.item.changed')).toBe(events);
    expect(await factAudits(t)).toBe(audits);
  });

  it.each<[string, Told[]]>([
    ['under other titles', PLAIN.map((fact) => ({ ...fact, title: `About the ${fact.category}` }))],
    [
      'in other words, another category, and quotes cut elsewhere',
      [
        told(
          'services',
          'Price of a visit',
          'inspection costs 90 dollars',
          'We come for 90 dollars.',
        ),
        told('policies', 'Guarantee', 'carry a ten year warranty', 'Guaranteed for a decade.'),
        told('other', 'When to come', 'open Monday to Friday', 'Visit us on weekdays.'),
      ],
    ],
    [
      'twice in one answer',
      [
        ...PLAIN,
        told('pricing', 'Cost', price(90), 'Our inspection is 90 dollars.'),
        told('services', 'Fee', price(90), 'The fee: 90 dollars.'),
      ],
    ],
  ])('%s: it stays the fact it was', async (_name, otherwise) => {
    let facts = PLAIN;
    const { t, shows } = await site(() => facts, PARAGRAPHS);
    const before = await factRows(t);
    facts = otherwise;
    await shows(...PARAGRAPHS, AREA);
    expect(await factRows(t)).toEqual(before);
    expect(await counted(t)).toMatchObject({ created: 0, updated: 0, kept: 0 });
  });

  it('with more than it said: the same fact with the new text, also the next time', async () => {
    const near = (places: string) => `We repair roofs in ${places}.`;
    let facts = [told('service_area', 'Service area', 'We repair roofs in Lakewood', 'Lakewood.')];
    const { t, shows } = await site(() => facts, [near('Lakewood')]);
    const { id, key } = await factNamed(t, 'Service area');
    const wide = near('Lakewood and Golden');
    facts = [told('service_area', 'Where we work', wide, 'Lakewood and Golden.')];
    await shows(wide);
    expect(await factRows(t)).toMatchObject([
      { id, key, title: 'Where we work', content: 'Lakewood and Golden.', version: 2 },
    ]);
    // Its new title is known, though its key is that of the old one.
    const other = near('Arvada');
    facts = [told('service_area', 'Where we work', other, 'Arvada.')];
    await shows(other);
    expect(await factRows(t)).toMatchObject([{ id, key, content: 'Arvada.', archived_at: null }]);
  });

  it('is not taken for another one: a new figure, or the other half of its passage, is a new fact', async () => {
    const SINCE = 'Family owned since 1998.';
    const LICENSED = 'Licensed contractor in Colorado.';
    const TAX = 'Our prices include the tax.';
    let facts = [
      told('team', 'History', SINCE),
      told('pricing', 'Inspection', TAX, 'An inspection is 90 dollars.'),
    ];
    const list = (n: string) => `Inspection: 90 dollars. ${n}`;
    const { t, shows } = await site(() => facts, [SINCE, TAX, list('')]);
    const before = await factRows(t);
    expect(before).toHaveLength(2);
    facts = [
      told('licenses', 'Licence', `${SINCE} ${LICENSED}`, LICENSED),
      told('pricing', 'Gutters', TAX, 'Gutter cleaning is 40 dollars.'),
    ];
    await shows(`${SINCE} ${LICENSED}`, TAX, list('Gutter cleaning: 40 dollars.'));
    const after = await factRows(t);
    expect(after.slice(0, 2)).toEqual(before);
    expect(
      after
        .slice(2)
        .map(({ title }) => title)
        .sort(),
    ).toEqual(['Gutters', 'Licence']);
  });

  const INSPECTION = 'Inspection 90 dollars.';
  it.each<[string, string, Told]>([
    [
      'its price',
      'Gutter cleaning 40 dollars.',
      told('pricing', 'Gutters', `${INSPECTION} Gutter cleaning 40 dollars.`, '40 dollars.'),
    ],
    [
      'the same price',
      'Gutter cleaning 90 dollars.',
      told(
        'pricing',
        'Gutters',
        `${INSPECTION} Gutter cleaning 90 dollars.`,
        'Gutter cleaning is 90 dollars.',
      ),
    ],
  ])(
    'the next line of a price list does not take the place of the one before it, given %s',
    async (_name, line, gutters) => {
      let facts = [told('pricing', 'Inspection', INSPECTION, '90 dollars.')];
      const { t, shows } = await site(() => facts, [INSPECTION]);
      const before = await factRows(t);
      // The answer leaves the first one out, which the page still says.
      facts = [gutters];
      await shows(`${INSPECTION} ${line}`);
      const after = await factRows(t);
      expect(after.slice(0, 1)).toEqual(before);
      expect(after.slice(1)).toMatchObject([{ content: gutters.content, archived_at: null }]);
    },
  );

  it('another office under the title of the first stands beside it while the page says both', async () => {
    const office = (place: string, hours: string) => `The ${place} office is open ${hours}.`;
    const lake = office('Lakewood', 'from 8 to 17');
    const golden = office('Golden', 'from 10 to 18');
    let facts = [told('hours', 'Opening hours', lake)];
    const { t, shows } = await site(() => facts, [lake]);
    const before = await factRows(t);
    facts = [told('hours', 'Opening hours', golden)];
    await shows(lake, golden);
    const both = await factRows(t);
    expect(both.slice(0, 1)).toEqual(before);
    expect(both.slice(1)).toMatchObject([{ title: 'Opening hours', content: golden }]);
    // Each stays the one it is, whichever the answer gives under the title, and however it is cut.
    for (const fact of [
      told('hours', 'Opening hours', golden),
      told('hours', 'Opening hours', lake),
      told('hours', 'Opening hours', golden.slice(4), golden),
    ]) {
      facts = [fact];
      await shows(lake, golden, AREA.repeat(facts.length), fact.quote);
      expect(await activeTexts(t)).toEqual([lake, golden]);
      expect(await factRows(t)).toHaveLength(2);
    }
    // The first one is gone from the page.
    facts = [told('hours', 'Opening hours', golden)];
    await shows(golden);
    expect(await activeTexts(t)).toEqual([golden]);
  });

  it('and the fact beside it that a person saw to since keeps its place', async () => {
    const office = (place: string, hours: string) => `The ${place} office is open ${hours}.`;
    const lake = office('Lakewood', 'from 8 to 17');
    const golden = office('Golden', 'from 10 to 18');
    const VISITS = 'By appointment only: 7 to 9.';
    let facts = [told('hours', 'Opening hours', lake)];
    const { t, shows } = await site(() => facts, [lake]);
    facts = [told('hours', 'Opening hours', golden)];
    await shows(lake, golden);
    const [, second] = await factRows(t);
    await updateItem(t.db, t.actor(), {
      id: second?.id as string,
      expectedVersion: 1,
      title: 'Golden',
      content: 'Call us first.',
    });
    const before = await factRows(t);
    // Another statement with the very same quote: its key would be that of the person's fact.
    facts = [told('hours', 'Opening hours', golden, 'Golden: 7 to 9 by appointment only.')];
    await shows(lake, golden, VISITS);
    expect(await factRows(t)).toEqual(before);
    expect(await counted(t)).toMatchObject({ created: 0, updated: 0, kept: 1 });
  });

  it('nor does a figure come beside a fact a restore left internal', async () => {
    const lake = 'The Lakewood office is open from 8 to 17.';
    const golden = 'The Golden office is open from 10 to 18.';
    let facts = [told('hours', 'Opening hours', lake)];
    const { t, shows } = await site(() => facts, [lake]);
    await asMigrator(
      t,
      `update tenant.knowledge_items set audience = 'internal' where tenant_id = $1::uuid`,
    );
    const before = await factRows(t);
    facts = [told('hours', 'Opening hours', golden)];
    await shows(lake, golden);
    expect(await factRows(t)).toEqual(before);
    expect(await counted(t)).toMatchObject({ created: 0, updated: 0, kept: 1 });
  });

  it('a new word of three letters is new too', async () => {
    const OIL = 'We repair oil boilers and stoves.';
    let facts = [told('services', 'Oil', 'We repair oil boilers', 'We repair oil boilers.')];
    const { t, shows } = await site(() => facts, [OIL]);
    const both = 'We repair oil boilers and gas boilers.';
    facts = [...facts, told('services', 'Gas', both, 'We repair gas boilers.')];
    await shows(both);
    expect((await activeTexts(t)).sort()).toEqual([
      'We repair gas boilers.',
      'We repair oil boilers.',
    ]);
  });

  it('a "not" that the page put in is new: what it takes back is told no more', async () => {
    const YES = 'We are open on Saturdays.';
    let facts = [told('hours', 'Saturdays', 'open on Saturdays', YES)];
    const { t, shows } = await site(() => facts, [YES]);
    const { id } = await factNamed(t, 'Saturdays');
    const no = 'We are not open on Saturdays.';
    facts = [told('hours', 'The weekend', 'not open on Saturdays', no)];
    await shows(no);
    expect(await factRows(t)).toMatchObject([{ id, content: no, archived_at: null }]);
  });

  it('what another page of the site says keeps its words when this one says more', async () => {
    const MORE = `${WARRANTY} Ask us for the terms.`;
    let facts: Told[] = [];
    const { t, source, shows } = await site(() => facts, [AREA]);
    await siteFacts(t, source, [
      { title: 'Warranty', category: 'warranties', quote: WARRANTY, path: '/about' },
    ]);
    const before = await factRows(t);
    facts = [told('other', 'Guarantee', MORE)];
    await shows(AREA, MORE);
    expect((await factRows(t))[0]).toEqual(before[0]);
    expect((await activeTexts(t)).sort()).toEqual([WARRANTY, MORE]);
  });

  it('a price whose quote is not the sentence of the price is replaced, whatever its title', async () => {
    const TAX = 'Our prices include the tax.';
    let facts = [told('pricing', 'Inspection', TAX, 'An inspection is 90 dollars.')];
    const { t, shows } = await site(() => facts, [TAX, 'Inspection: 90 dollars.']);
    const { id } = await factNamed(t, 'Inspection');
    facts = [told('pricing', 'Cost of a visit', TAX, 'An inspection is 120 dollars.')];
    await shows(TAX, 'Inspection: 120 dollars.');
    expect(await factRows(t)).toMatchObject([{ id, content: 'An inspection is 120 dollars.' }]);
  });

  it('what one fact said and the answer now gives as two is not lost', async () => {
    const BOTH = 'An inspection costs 90 dollars, credited against any later repair.';
    let facts = [told('pricing', 'Inspection', BOTH)];
    const { t, shows } = await site(() => facts, [BOTH]);
    facts = [
      told('pricing', 'Credit', BOTH, 'Credited against any later repair.'),
      told('pricing', 'Inspection', BOTH, 'An inspection costs 90 dollars.'),
    ];
    await shows(BOTH, AREA);
    expect((await activeTexts(t)).sort()).toEqual([
      'An inspection costs 90 dollars.',
      'Credited against any later repair.',
    ]);
  });
});

describe('a fact of the page that a person saw to', () => {
  const PARAGRAPHS = [price(90), WARRANTY, HOURS];
  const OTHERWISE = [
    told('pricing', 'Price of a visit', 'inspection costs 90 dollars', 'A visit is 90 dollars.'),
    told('warranties', 'Guarantee', 'carry a ten year warranty', 'Guaranteed for ten years.'),
    told('other', 'When to come', 'open Monday to Friday', 'On weekdays from eight.'),
  ];

  it.each<[string, Told[], string[]]>([
    ['again', PLAIN, [...PARAGRAPHS, AREA]],
    ['in other words', OTHERWISE, [...PARAGRAPHS, AREA]],
    [
      'with another price under another title',
      [told('pricing', 'Price of a visit', price(120))],
      [price(120), WARRANTY, HOURS],
    ],
  ])('edited, internal, archived: it stays, given %s', async (_name, given, paragraphs) => {
    let facts = PLAIN;
    const { t, shows } = await site(() => facts, PARAGRAPHS);
    const of = async (title: string) => {
      const { id, version } = await factNamed(t, title);
      return { id, expectedVersion: Number(version) };
    };
    await updateItem(t.db, t.actor(), {
      ...(await of('Inspection')),
      title: 'Our inspection',
      content: 'Members pay 80.',
    });
    await updateItem(t.db, t.actor(), { ...(await of('Warranty')), audience: 'internal' });
    await archiveItem(t.db, t.actor(), { ...(await of('Opening hours')), archived: true });
    const before = await factRows(t);
    facts = given;
    await shows(...paragraphs);
    expect(await factRows(t)).toEqual(before);
    expect(await counted(t)).toMatchObject({ created: 0, updated: 0, kept: given.length });
    // The title a person gave it is the fact too, whatever its words.
    facts = [told('pricing', 'our inspection', AREA, 'Example County.')];
    await shows(...paragraphs, AREA, 'More.');
    expect(await factRows(t)).toEqual(before);
  });

  it('the next line of a price list is no fact of theirs: it is stored beside it', async () => {
    const INSPECTION = 'Inspection 90 dollars.';
    let facts = [told('pricing', 'Inspection', INSPECTION)];
    const { t, shows } = await site(() => facts, [INSPECTION]);
    const { id, version } = await factNamed(t, 'Inspection');
    await archiveItem(t.db, t.actor(), { id, expectedVersion: Number(version), archived: true });
    const before = await factRows(t);
    const list = `${INSPECTION} Gutter cleaning 40 dollars.`;
    facts = [
      told('pricing', 'Gutters', list, 'Gutter cleaning is 40 dollars.'),
      // What they archived does not come back in a longer sentence.
      told(
        'services',
        'All of it',
        list,
        'Inspection 90 dollars, gutter cleaning 40, photos and a written report.',
      ),
    ];
    await shows(list, 'We take photos and give a written report.');
    const after = await factRows(t);
    expect(after.slice(0, 1)).toEqual(before);
    expect(after.slice(1)).toMatchObject([{ title: 'Gutters' }]);
  });

  it('of another page of the website: nothing is stored beside it under the title a person gave', async () => {
    let facts: Told[] = [];
    const { t, source, shows } = await site(() => facts, [WARRANTY]);
    await siteFacts(t, source, [
      { title: 'Our area', quote: AREA, path: '/about', editedBy: t.userId },
      { title: 'Our hours', quote: HOURS, path: '/about', editedBy: t.userId, archived: true },
    ]);
    const before = await factRows(t);
    facts = [told('services', 'our area', WARRANTY), told('services', 'Our hours', price(90))];
    await shows(WARRANTY, price(90));
    expect(await factRows(t)).toEqual(before);
    expect(await counted(t)).toMatchObject({ created: 0, updated: 0, kept: 2 });
  });

  it('answered: the answer stays and nothing of its title is stored beside it', async () => {
    let facts: Told[] = [];
    const { t, source, shows } = await site(() => facts, [WARRANTY]);
    // As an answer keeps it, and one that still names the page it was first taken from.
    await siteFacts(t, source, [
      {
        title: 'Warranty',
        category: 'warranties',
        content: 'Twelve.',
        quote: null,
        origin: 'answer',
        sourceId: null,
      },
      { title: 'Hours', category: 'hours', content: 'From nine.', quote: HOURS, origin: 'answer' },
    ]);
    const before = await factRows(t);
    facts = [
      told('warranties', 'Warranty', WARRANTY),
      told('hours', 'Hours', HOURS),
      told('other', 'When to come', 'open Monday to Friday', 'On weekdays.'),
    ];
    await shows(WARRANTY, HOURS);
    expect(await factRows(t)).toEqual(before);
    expect(await counted(t)).toMatchObject({ created: 0, updated: 0, kept: 3 });
  });
});
