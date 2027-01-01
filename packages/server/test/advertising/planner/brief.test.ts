// The brief on the database (Q41.1405): every invented business and every hole gives what a careful
// person read out of it, with its source; what staff set wins; nothing for members only and no
// person is in it; it stays small whatever a tenant holds.
import type { Category } from '@erp/ads';
import type { Actor, JsonObject, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, expectTypeOf, it } from 'vitest';
import {
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../../src/adapters/model.ts';
import {
  areasIn,
  type BriefValues,
  type GatheredBrief,
  gather,
  gatherBrief,
  valuesIn,
} from '../../../src/advertising/planner/brief.ts';
import { type BusinessFact, readBusiness } from '../../../src/advertising/planner/knowledge.ts';
import { ENGLISH_SPEAKING } from '../../../src/advertising/planner/place-names.ts';
import { openRun, readRun, storeStage, takeRun } from '../../../src/advertising/planner/runs.ts';
import { patchPlannerState } from '../../../src/advertising/planner/state.ts';
import type { RestrictedTrade } from '../../../src/advertising/planner/trades.ts';
import {
  inChange,
  type KnowledgeTenant,
  seedFacts,
  setAiSends,
  unique,
} from '../../knowledge/support.ts';
import { type BusinessCase, businessCases, caseFiles, holeCases, readCase } from './cases/load.ts';
import { type Stored, storeBusiness, withIds } from './support.ts';

const NOW = '2026-12-10T08:00:00.000Z';
const actor: Actor = { userId: null, staffId: null, requestId: 'planner-brief-test' };

const tenants: string[] = [];
let asked = 0;
setModelTurnListenerForTests(() => {
  asked += 1;
});
setModelStepListenerForTests(() => {
  asked += 1;
});
afterAll(async () => {
  setModelTurnListenerForTests(null);
  setModelStepListenerForTests(null);
  for (const tenantId of tenants) await purgeTenant(tenantId);
}, 60_000);

async function store(one: Stored): Promise<KnowledgeTenant> {
  const t = await storeBusiness('adbri', one);
  tenants.push(t.tenantId);
  return t;
}
const fact = (category: string, content: string, title = 'About us'): BusinessFact => ({
  ...{ id: newId(), category, title, content, byPerson: false },
});
const ENTITY = {
  name: 'Garcia Plumbing',
  legalName: 'Garcia Plumbing LLC',
  country: 'US',
  address: { city: 'Tampa', region: 'FL' },
};
const business = (facts: BusinessFact[], more: Partial<Stored> = {}): Stored => ({
  ...{ entity: ENTITY, website: 'https://garcia-plumbing.example', pages: [], facts },
  ...more,
});
const plumber = () => {
  const file = caseFiles('businesses').find((one) => one.file === 'plumber.json');
  return withIds(readCase(file?.data));
};
const json = (value: unknown) => JSON.stringify(value);

/** English names of the regions of the cases: the files hold them as the addresses write them. */
const IN_ENGLISH: Record<string, string> = { YUC: 'Yucatán', QC: 'Quebec', FL: 'Florida' };

/** The one case with two offers: its file has them in another order than the brief reads facts in. */
const FIRST_OFFER: Record<string, string> = {
  'moving-company': '10% de descuento de martes a jueves. No incluye días festivos',
};

function expectBrief(got: GatheredBrief, one: BusinessCase) {
  const { brief } = got;
  const { expected, entity } = one;
  const { sources } = brief;
  const country = entity?.country ?? '';

  // Language: an unclear one is English only in an English-speaking country.
  const assumed = expected.language ?? (ENGLISH_SPEAKING.has(country) ? 'en' : null);
  expect(got.language).toBe(assumed);
  expect(brief.language).toBe(assumed === 'en' || assumed === 'es' ? assumed : 'und');
  expect(sources.language).toBe(
    brief.language === 'und' ? undefined : expected.language ? 'knowledge' : 'guess',
  );

  // The file expects the titles in its own order; the brief has an order of its own.
  const [titles = '', begin = ''] = (expected.what?.starts ?? '').split('. ');
  const found = brief.what.slice(0, titles.length);
  expect(found.split(', ').sort()).toEqual(titles.split(', ').sort());
  for (const part of [begin, ...(expected.what?.holds ?? [])]) expect(brief.what).toContain(part);
  expect(brief.what === '').toBe(expected.what === null);
  expect(sources.what).toBe(expected.what ? 'knowledge' : undefined);

  expect(got.kind).toBe(expected.kind);
  expect(brief.categories).toEqual(expected.restricted);
  const byInbox = (got.facts.categories ?? []).length === 0;
  expect(sources.categories).toBe(
    expected.restricted.length === 0 ? undefined : byInbox ? 'organization' : 'knowledge',
  );
  expect(brief.goal).toBe(expected.goal);
  expect(sources.goal).toBe(expected.goal === 'sales' ? 'knowledge' : 'guess');

  const groups = (text: string) => text.split(', ').sort();
  if (expected.customers) expect(groups(brief.customers)).toEqual(groups(expected.customers));
  else expect(brief.customers).not.toBe('');
  expect(sources.customers).toBe(expected.customers ? 'knowledge' : 'guess');

  const offer = FIRST_OFFER[one.id] ?? expected.offer?.text;
  const ofOffer = one.facts.find(({ content }) => offer && content.startsWith(offer));
  expect(brief.offer).toBe(offer ?? null);
  expect(got.facts.offer).toEqual(ofOffer && [ofOffer.id]);
  expect(sources.offer).toBe(expected.offer ? 'knowledge' : undefined);
  expect(brief.proven).toEqual(expect.arrayContaining(expected.proven.must));
  for (const never of expected.proven.never) expect(brief.proven.join('\n')).not.toContain(never);
  expect(sources.proven).toBe('knowledge');

  // Without an entity the workspace's name is the one name there is.
  const own = entity ? [] : brief.brands.slice(0, 1);
  expect(brief.brands.toSorted()).toEqual([...own, ...expected.brands].sort());
  expect(sources.brands).toBe('organization');
  brief.brands.forEach((name, at) => {
    const isOwn = own.includes(name) || name === entity?.name || name === entity?.legalName;
    expect(sources[`brands.${at}`], name).toBe(isOwn ? undefined : 'knowledge');
  });

  const { place } = expected;
  if (place === null) {
    expect(brief.where).toEqual([]);
    expect(sources.where).toBeUndefined();
  } else {
    expect(brief.where).toHaveLength(1);
    const restricted = expected.restricted.length > 0;
    expect(brief.where[0]).toMatchObject({
      ...{ country: place.country, city: place.city },
      postalCode: restricted ? null : place.postalCode,
      ...{ radiusKm: null, latitude: null, longitude: null },
    });
    const english = IN_ENGLISH[place.region ?? ''];
    if (english) expect(brief.where[0]?.region).toBe(english);
    else expect(brief.where[0]?.region?.length).toBeGreaterThan(2);
    expect(sources.where).toBe('organization');
  }

  expect(brief.websiteUrl).toBe(one.website ? `${one.website}/` : '');
  expect(sources.websiteUrl).toBe(one.website ? 'knowledge' : undefined);
  expect({ ...brief, sources: null }).toMatchObject({ phone: null, otherBrands: [], fileIds: [] });

  // The lists: whole, numbered, each text beside its fact.
  const of = (category: string) => one.facts.filter((f) => f.category === category);
  const byId = <T extends { factId: string }>(list: T[]) =>
    list.toSorted((a, b) => (a.factId < b.factId ? -1 : 1)).map(({ factId, ...rest }) => rest);
  const wholes = (category: string) =>
    of(category).map(({ id, title, content }) => ({ n: 0, factId: id, title, text: content }));
  expect(got.services.map(({ n }) => n)).toEqual(got.services.map((_, at) => at + 1));
  expect(byId(got.services.map((s) => ({ ...s, n: 0 })))).toEqual(byId(wholes('services')));
  expect(byId(got.areaFacts.map((a) => ({ ...a, n: 0 })))).toEqual(
    byId(
      wholes('service_area').map(({ title, text, ...rest }) => ({
        ...rest,
        text: `${title}\n${text}`,
      })),
    ),
  );
  const isOfPeople = (page: string) => page.endsWith('/our-team');
  const pages = one.pages.filter((page) => !isOfPeople(page)).sort();
  expect(got.pages.map(({ url }) => url).sort()).toEqual(pages);
  expect(got.leftOut).toEqual({ services: 0, pages: 0, areaFacts: 0, places: [] });
}

describe('every business and every hole', () => {
  const all = [...businessCases(), ...holeCases()].map((one) => [one.id, withIds(one)] as const);
  it.each(all)('%s', async (_id, one) => {
    const { db } = await store(one);
    expectBrief(await gather(db, { values: {} }), one);
    expect(asked).toBe(0);
  });
});

describe('the language', () => {
  const FRENCH = 'Nous lavons les tapis et les rideaux dans votre maison, avec des produits doux.';
  it.each([
    ['unclear in the US: English, as a guess', 'US', 'Yoga, Vinyasa.', 'en', 'en', 'guess'],
    ['unclear in Mexico: unknown', 'MX', 'Yoga, Vinyasa.', null, 'und', undefined],
    ['unclear without a country: unknown', null, 'Yoga, Vinyasa.', null, 'und', undefined],
    ['French in the US: not supported', 'US', FRENCH, 'other', 'und', undefined],
  ])('%s', async (_, country, content, language, tag, source) => {
    const entity = { ...ENTITY, country };
    const { db } = await store(business([fact('services', content, 'Yoga')], { entity }));
    const got = await gather(db, { values: {} });
    expect([got.language, got.brief.language, got.brief.sources.language]).toEqual([
      ...[language, tag, source],
    ]);
  });
});

describe('what staff set', () => {
  it('wins, member by member, and a null gives it back to the rules', async () => {
    const { db } = await store(plumber());
    const ours = await gather(db, { values: {} });
    const set = {
      what: 'Pipes of all kinds',
      where: [
        {
          ...{ country: 'US', region: 'FL', city: 'Nueva Aldea', postalCode: null },
          ...{ radiusKm: 30, latitude: 27.9, longitude: -82.4 },
        },
      ],
      customers: 'hotels',
      goal: 'calls',
      language: 'es-MX',
      websiteUrl: 'https://pipes.example/',
      offer: 'Free hose',
      phone: '+1 813 555 0142',
      proven: ['Since 1998'],
      brands: ['Pipes'],
      otherBrands: ['Marrowby'],
      categories: ['housing'],
      fileIds: ['a-file'],
    } satisfies BriefValues;
    const { brief, language, facts } = await gather(db, { values: set });
    const { sources, ...values } = brief;
    // The region in English; the city, which we do not know, as staff wrote it.
    expect(values).toEqual({ ...set, where: [{ ...set.where[0], region: 'Florida' }] });
    expect(sources).toEqual(Object.fromEntries(Object.keys(set).map((name) => [name, 'staff'])));
    expect(language).toBe('es');
    expect(facts).toEqual({});

    const one = await gather(db, { values: { ...set, ...nulls(set), customers: 'hotels' } });
    expect(one.brief).toEqual({
      ...{ ...ours.brief, customers: 'hotels' },
      sources: { ...ours.brief.sources, customers: 'staff' },
    });
    expect(one.hash).not.toBe(ours.hash);
    expect(await gather(db, { values: nulls(set) })).toEqual(ours);
  });
  const nulls = (set: BriefValues): BriefValues =>
    Object.fromEntries(Object.keys(set).map((name) => [name, null]));

  it('a restricted category of staff takes the postal code off the address', async () => {
    const { db } = await store(plumber());
    const where = async (values: BriefValues) =>
      (await gather(db, { values })).brief.where.map(({ postalCode }) => postalCode);
    expect(await where({})).toEqual(['33602']);
    expect(await where({ categories: ['credit'] })).toEqual([null]);
  });

  it('is read from the row of the planner with the files of `media`', () => {
    const media = [{ fileId: 'f-1', use: 'photo', ratio: '1:1' }, { use: 'logo' }];
    expect(valuesIn({ values: { what: 'Pipes' }, media })).toEqual({
      ...{ what: 'Pipes', fileIds: ['f-1'] },
    });
    expect(valuesIn({ values: {}, media: [] })).toEqual({});
  });
});

describe('the hash', () => {
  const FACTS = [
    ['services', 'We clear clogged drains for you.', 'Drains'],
    ['services', 'We repair water heaters.', 'Heaters'],
    ['service_area', 'We serve Tampa and Brandon.', 'Service area'],
    ['differentiators', 'Trusted by families and small businesses since 1998.', 'Why us'],
    ['pricing', 'Free estimates.', 'Estimates'],
    ['pricing', 'Free camera inspection.', 'Camera'],
    ['brands', 'We install Norvane and Aquastead.', 'Brands'],
  ] as const;
  const some = (rows: readonly (readonly [string, string, string])[] = FACTS) =>
    rows.map((row) => fact(...row));
  const pages = ['a', 'b', 'c'].map((path) => `https://garcia-plumbing.example/${path}`);
  const gathered = async (facts: BusinessFact[], more: Partial<Stored> = {}) =>
    gather((await store(business(facts, { pages, ...more }))).db, { values: {} });

  it('is the same for the same facts in another order and with other ids', async () => {
    const [one, other] = [
      await gathered(some()),
      await gathered(some(FACTS.toReversed()), { pages: pages.toReversed() }),
    ];
    expect(other.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(other.hash).toBe(one.hash);
    expect(other.brief).toEqual(one.brief);
    expect(other.services.map(({ title }) => title)).toEqual(['Drains', 'Heaters']);
  });

  it('changes with a word of a service, a page or the place', async () => {
    const edited = FACTS.map(
      ([category, content, title]) =>
        [category, content.replace('water heaters', 'boilers'), title] as const,
    );
    const hashes = [
      (await gathered(some())).hash,
      (await gathered(some(edited))).hash,
      (await gathered(some(), { pages: pages.slice(1) })).hash,
      (await gathered(some(), { entity: { ...ENTITY, address: { city: 'Miami' } } })).hash,
    ];
    expect(new Set(hashes).size).toBe(4);
  });
});

describe('the limits', () => {
  const CATEGORIES = [
    'services',
    'service_area',
    'pricing',
    'reviews',
    'brands',
    'differentiators',
  ];
  /** 4,000 characters, other ones in every fact. */
  const long = (sentence: (at: number) => string) => {
    let text = '';
    for (let at = 0; text.length < 4_000; at += 1) text += `${sentence(at)} `;
    return text.slice(0, 4_000).trimEnd();
  };

  it('500 facts of 4,000 characters stay under 128 KiB and end in under 1 s', async () => {
    const facts = Array.from({ length: 500 }, (_, at) => {
      const category = CATEGORIES[at % CATEGORIES.length] ?? '';
      const content = long(
        (n) =>
          `We repair pipe ${at}-${n} from $${at + n + 1} in your home, señora, and we install pumps.`,
      );
      return { ...fact(category, content, `Repair ${at}`), byPerson: at >= 490 };
    });
    const pages = Array.from(
      { length: 80 },
      (_, at) => `https://garcia-plumbing.example/${'x'.repeat(at + 1)}`,
    );
    const { db } = await store(business(facts, { pages }));
    await gather(db, { values: {} });
    const from = performance.now();
    const got = await gather(db, { values: {} });
    expect(performance.now() - from).toBeLessThan(1_000);

    expect(Buffer.byteLength(json(got))).toBeLessThan(128 * 1024);
    expect([got.services.length, got.areaFacts.length, got.pages.length]).toEqual([40, 20, 60]);
    expect(got.leftOut).toEqual({ services: 44, areaFacts: 64, pages: 20, places: [] });
    for (const { title, text, factId } of got.services) {
      expect(title.length + text.length).toBeLessThanOrEqual(600);
      expect(text.length).toBeGreaterThan(550);
      const whole = facts.find(({ id }) => id === factId)?.content ?? '';
      expect(whole.startsWith(text)).toBe(true);
      // Cut where a word ends.
      expect(whole[text.length]).toBe(' ');
    }
    for (const { text } of got.areaFacts) expect(text.length).toBeLessThanOrEqual(1_000);
    // What a person gave stands first, and so do the shortest paths.
    const byPerson = new Set(facts.filter((one) => one.byPerson).map(({ id }) => id));
    const flags = got.services.map(({ factId }) => byPerson.has(factId));
    expect(flags).toEqual(flags.toSorted((a, b) => Number(b) - Number(a)));
    expect(flags[0]).toBe(true);
    expect(got.pages.at(-1)?.path).toBe(`/${'x'.repeat(60)}`);
  });

  it('stays under 128 KiB in letters of three bytes, with the most staff may set', async () => {
    const facts = Array.from({ length: 500 }, (_, at) => {
      const category = CATEGORIES[at % CATEGORIES.length] ?? '';
      return fact(
        category,
        long((n) => `配管修理 ${at}-${n} は $${at + n + 1} です。`),
        `修理 ${at}`,
      );
    });
    const { db } = await store(business(facts));
    const got = await gather(db, { values: { otherBrands: ['x'.repeat(32_000)] } });
    expect(Buffer.byteLength(json(got))).toBeLessThan(128 * 1024);
    expect(got.services.length).toBeGreaterThan(5);
    expect(got.services.length + got.leftOut.services).toBe(84);
  });
});

/** The categories a brief reads, each with words that would come out of it. */
const PLANTED = {
  services: 'We polish zorbex floors.',
  service_area: 'We serve Zorbexville.',
  brands: 'We install Zorbexon.',
  pricing: '10% off zorbex floors.',
  financing: 'Zorbex plans with 0% interest.',
  licenses: 'Zorbex License No. 48213.',
  warranties: '9-year zorbex warranty.',
  reviews: '4.9 zorbex stars from 212 reviews.',
  differentiators: 'Zorbex work since 1987.',
  hours: 'Zorbex line open 8am to 5pm.',
};
const seeds = (audience: 'internal' | 'public') =>
  Object.entries(PLANTED).map(([category, content]) => ({
    ...{ category: category as keyof typeof PLANTED, content, audience },
    ...{ title: 'Zorbex', origin: 'manual' as const },
  }));

const leaveAreas = (t: KnowledgeTenant, areas: JsonObject[]) =>
  inChange(t.db, (tx) => patchPlannerState(tx, () => ({ last: { areas } }), NOW));
const areaOf = (factId: string) => ({
  ...{ factId, quote: 'We serve Zorbexville', region: null, city: 'Zorbexville', postalCode: null },
});

describe('what may leave', () => {
  const ALL = { categories: Object.keys(PLANTED) };
  const everything = async (db: TenantDb, areas = [] as ReturnType<typeof areaOf>[]) => ({
    business: await readBusiness(db, ALL),
    gathered: await gather(db, { values: {}, areas }),
    brief: await gatherBrief(db),
  });

  it('a fact for members only is nowhere and changes nothing, the same for everyone is', async () => {
    const t = await store(
      business([fact('services', 'We clear clogged drains for you.', 'Drains')], {
        pages: ['https://garcia-plumbing.example/drains'],
      }),
    );
    const before = await everything(t.db);
    const ids = await seedFacts(t, seeds('internal'));
    const areas = ids.map(areaOf);
    await leaveAreas(t, areas);
    for (const sends of ['public', 'all'] as const) {
      await setAiSends(t, sends);
      const now = await everything(t.db, areas);
      expect(json(now)).not.toMatch(/zorbex/i);
      for (const id of ids) expect(json(now)).not.toContain(id);
      expect(now).toEqual(before);
    }

    const open = await seedFacts(t, seeds('public'));
    await leaveAreas(t, open.map(areaOf));
    const now = await everything(t.db, open.map(areaOf));
    expect(now.business.facts.filter(({ id }) => open.includes(id))).toHaveLength(open.length);
    const { brief, services, areaFacts, hash } = now.gathered;
    expect(hash).not.toBe(before.gathered.hash);
    for (const part of [brief.what, brief.offer, brief.proven, brief.brands, brief.where]) {
      expect(json(part)).toMatch(/zorbex/i);
    }
    expect(json(services)).toContain('zorbex floors');
    expect(json(areaFacts)).toContain('Zorbexville');
    expect(brief.where.map(({ city }) => city)).toEqual(['Tampa', 'Zorbexville']);
    expect(brief.sources).toMatchObject({ where: 'organization', 'where.1': 'knowledge' });
    expect(now.brief).toEqual(brief);

    await setAiSends(t, 'off');
    const off = await everything(t.db, open.map(areaOf));
    expect(off.business).toEqual({ facts: [], website: null, pages: [] });
    expect(off.gathered).toMatchObject({
      ...{ services: [], pages: [], areaFacts: [], facts: {} },
      leftOut: { services: 0, pages: 0, areaFacts: 0, places: [] },
      brief: { what: '', websiteUrl: '', offer: null, proven: [] },
    });
    expect(json(off)).not.toMatch(/zorbex|drains|garcia-plumbing\.example/i);
    expect(off.brief).toEqual(off.gathered.brief);
  });
});

describe('no person', () => {
  const PERSONS = /oswaldo|prieto|maria|lopez|quince|5550142|555-0142|happy\.example/i;
  const SAID = [
    'Oswaldo Prieto cuts hair.',
    '"They were so kind to my mother," said Quince Prieto.',
    'Write to oswaldo@happy.example for a date.',
    'Call 813-555-0142 and ask.',
  ];
  /** A name alone in a fact `brands` reads like "John Deere": the rules accept that it stays. */
  const AS_A_BRAND = ['Oswaldo Prieto cuts hair.', 'Recommended by Oswaldo Prieto.'] as const;
  const CLEAN = 'We cut hair and trim beards.';

  it('no name, message, address or number is in the brief or in the row it is stored in', async () => {
    const facts = Object.keys(PLANTED).flatMap((category) =>
      SAID.map((said) => (category === 'brands' ? said.replace(...AS_A_BRAND) : said)).flatMap(
        (said) => [
          fact(category, `${CLEAN} ${said}`),
          fact(category, CLEAN, said),
          fact(category, said, said),
        ],
      ),
    );
    const area = fact('service_area', 'We serve Oswaldo Prieto. We serve Tampa and Brandon.');
    const t = await store(
      business([...facts, area], {
        pages: ['', 'team/maria-lopez', 'cuts', 'cuts?by=maria-lopez'].map(
          (path) => `https://garcia-plumbing.example/${path}`,
        ),
      }),
    );
    // In the CRM too, which nothing here reads.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.records_v2 (tenant_id, id, type_id, data)
         values ($1::uuid, $2::uuid, $3::uuid, $4::jsonb)`,
        [tx.tenantId, newId(), newId(), json({ name: 'Oswaldo Prieto', note: SAID.join(' ') })],
      ),
    );
    const named = { factId: area.id, region: null, postalCode: null };
    const got = await gather(t.db, {
      values: {},
      areas: [
        { ...named, quote: 'We serve Oswaldo Prieto', city: 'Oswaldo Prieto' },
        { ...named, quote: 'We serve Tampa and Brandon', city: 'Brandon' },
      ],
    });
    const { run } = await openRun(t.db, actor, {
      ...{ cause: 'start', causeMark: newId(), stage: 'gather', now: NOW },
    });
    const taken = await takeRun(t.db, actor, { now: NOW });
    const held = { runId: run.id, leaseId: taken?.leaseId ?? '' };
    const work: JsonObject = JSON.parse(json(got));
    await storeStage(t.db, actor, { ...held, stage: 'choose', work, now: NOW });
    const row = await readRun(t.db, run.id);
    expect(row?.work).toEqual(work);

    for (const all of [got, row, await gatherBrief(t.db)]) expect(json(all)).not.toMatch(PERSONS);
    // What stands beside them is there, so the readers did read.
    expect(got.brief.brands.slice(0, 2)).toEqual(['Garcia Plumbing', 'Garcia Plumbing LLC']);
    expect(got.brief.where.map(({ city }) => city)).toEqual(['Tampa', 'Brandon']);
    expect(got.brief.what).toContain(CLEAN);
    expect(got.services.some(({ text }) => text === CLEAN)).toBe(true);
    expect(got.areaFacts.some(({ text }) => text.includes('Tampa and Brandon'))).toBe(true);
    expect(got.pages.map(({ path }) => path)).toEqual(['/', '/cuts']);
  });

  it.each([
    ['Ponte Quinta', 'We cut hair in Ponte Quinta.', true],
    ['Marion', 'Marion Prieto cuts hair.', false],
  ])('the city %s: "%s"', async (city, sentence, stands) => {
    const entity = { ...ENTITY, address: { city, region: 'FL' } };
    const { db } = await store(
      business([fact('services', `${CLEAN} ${sentence}`, 'Haircuts')], { entity }),
    );
    const { services, brief } = await gather(db, { values: {} });
    const text = stands ? `${CLEAN} ${sentence}` : CLEAN;
    expect(services.map((one) => one.text)).toEqual([text]);
    expect(brief.what).toBe(`Haircuts. ${text}`);
  });

  it('a service of which nothing is left is none; a clean title is one', async () => {
    const said = ['Oswaldo Prieto cuts hair.', 'Our owner Oswaldo cuts hair.'];
    const facts = said.map((text) => fact('services', text, 'Oswaldo Prieto'));
    const nobody = await store(business(facts));
    const empty = await gather(nobody.db, { values: {} });
    expect(empty).toMatchObject({ services: [], leftOut: { services: 0 }, brief: { what: '' } });
    expect(empty.brief.sources.what).toBeUndefined();

    const clean = fact('services', 'Oswaldo Prieto cuts hair.', 'Haircuts');
    const one = await store(business([...said.map((text) => fact('services', text, text)), clean]));
    expect(await gather(one.db, { values: {} })).toMatchObject({
      services: [{ n: 1, title: 'Haircuts', text: '', factId: clean.id }],
      brief: { what: 'Haircuts' },
    });
  });
});

describe('the seams', () => {
  it('the restricted trades are categories of the kernel, all of them', () => {
    expectTypeOf<RestrictedTrade>().toEqualTypeOf<Category>();
  });

  it('areas of another shape in the row are none', () => {
    const area = areaOf('any text');
    expect(areasIn({ areas: [area, { factId: 'x' }, null, 'Tampa'] })).toEqual([area]);
    expect(areasIn({ areas: 'Tampa' })).toEqual([]);
    expect(areasIn({})).toEqual([]);
  });

  it('two tenants with the same facts share nothing', async () => {
    const mark = unique('mark');
    const mine = await store(business([fact('services', `We clean ${mark} boilers.`)]));
    const other = await store(business([fact('services', 'We clean boilers.')]));
    expect(json(await gather(mine.db, { values: {} }))).toContain(mark);
    expect(json(await gather(other.db, { values: {} }))).not.toContain(mark);
  });
});
