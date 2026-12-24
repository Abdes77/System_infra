// The free half of the planner as one piece, on the database (TADAS00; Q41.1401, Q41.1404,
// Q41.1432): every invented business is stored as a tenant's facts, source, pages and entity, read
// back, read by every reader the way the brief will call them, and its answers go through a whole
// run and into the state row. Then two tenants of one trade at once, and one whose facts are full
// of names.
import type { Actor, JsonObject, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { KNOWLEDGE_CATEGORIES } from '@erp/knowledge';
import { defaultEntity, ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, describe, expect, it } from 'vitest';
import {
  brandsIn,
  customersOf,
  languageOf,
  whatOf,
} from '../../../src/advertising/planner/facts.ts';
import {
  type BusinessFact,
  type BusinessKnowledge,
  readBusiness,
} from '../../../src/advertising/planner/knowledge.ts';
import {
  isPersonPage,
  smallWordsOf,
  withoutPersons,
} from '../../../src/advertising/planner/persons.ts';
import { englishPlace } from '../../../src/advertising/planner/place-names.ts';
import { offerOf, provenIn } from '../../../src/advertising/planner/proven.ts';
import { quoteHolds } from '../../../src/advertising/planner/quote.ts';
import {
  type Also,
  countAsk,
  endRun,
  type Held,
  lastRun,
  openRun,
  openRunOf,
  readRun,
  storeStage,
  takeRun,
} from '../../../src/advertising/planner/runs.ts';
import { patchPlannerState, readPlannerState } from '../../../src/advertising/planner/state.ts';
import { findTrade } from '../../../src/advertising/planner/trades.ts';
import { asMigrator, type KnowledgeTenant, knowledgeTenant } from '../../knowledge/support.ts';
import { type BusinessCase, businessCases, caseFiles, readCase } from './cases/load.ts';
import { addFacts, addPages, addSourceRow } from './support.ts';

const actor: Actor = { userId: null, staffId: null, requestId: 'planner-free-half-test' };
const at = (seconds: number) =>
  new Date(Date.parse('2026-12-10T08:00:00Z') + seconds * 1_000).toISOString();

const tenants: string[] = [];
afterAll(async () => {
  for (const tenantId of tenants) await purgeTenant(tenantId);
}, 60_000);

/** The case with the ids its facts have in the database, wherever it names one. */
function withIds(one: BusinessCase, ids = new Map(one.facts.map(({ id }) => [id, newId()]))) {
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

type Stored = Pick<BusinessCase, 'entity' | 'website' | 'pages' | 'facts'>;
async function store({ entity, website, pages, facts }: Stored): Promise<KnowledgeTenant> {
  const t = await knowledgeTenant('adfre');
  tenants.push(t.tenantId);
  const sourceId = await addSourceRow(t.db, new URL(website ?? '').hostname);
  await addPages(
    t.db,
    sourceId,
    pages.map((url) => [url, 'read']),
  );
  await addFacts(t.db, sourceId, facts);
  const { id } = await ensureDefaultEntity(t.db, t.actor(), { name: entity?.name ?? '' });
  await asMigrator(
    t,
    `update tenant.legal_entities set name = $3, legal_name = $4, country = $5, address = $6::jsonb
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id, entity?.name, entity?.legalName, entity?.country, JSON.stringify(entity?.address)],
  );
  return t;
}

const byId = (facts: readonly BusinessFact[]) =>
  facts.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

type Entity = NonNullable<BusinessCase['entity']>;
interface Known extends Pick<BusinessKnowledge, 'facts' | 'pages'> {
  entity: Entity;
  inboxTrade: string | null;
}

/** All readers, called as the brief calls them (TADAS04d). */
function answersOf({ facts, pages, entity, inboxTrade }: Known) {
  const { country, address } = entity;
  const { region = null, city = null, postalCode = null } = address;
  const own = [entity.name, entity.legalName];
  const brands = brandsIn(facts, own);
  // A brand has at most 40 characters and one way to write it; the business's own names have both.
  const names = [...new Set([...own, ...brands])];
  // The city belongs to what is said of the services, and to nothing else.
  const withCity = city === null ? names : [...names, city];
  const known = smallWordsOf(facts.flatMap(({ title, content }) => [title, content]));
  const language = languageOf(facts);
  const textsOf = (kind: 'services' | 'service_area', own: readonly string[]) =>
    facts
      .filter(({ category }) => category === kind)
      .map(({ id, title, content }) => ({
        factId: id,
        title: withoutPersons(title, { kind, names: own, known }),
        text: withoutPersons(content, { kind, names: own, known }),
      }))
      .filter(({ title, text }) => title !== '' || text !== '');
  return {
    language,
    brands,
    what: whatOf(facts, withCity),
    customers: customersOf(facts, language === 'es' ? 'es' : 'en'),
    trade: findTrade({ facts, inboxTrade }),
    offer: offerOf(facts, names),
    proven: provenIn(facts, names, 100),
    services: textsOf('services', withCity),
    areas: textsOf('service_area', names),
    pages: pages.filter(({ url }) => !isPersonPage(new URL(url).pathname, names)),
    place: country ? englishPlace({ country, region, city, postalCode }) : null,
  };
}
type Answers = ReturnType<typeof answersOf>;

/** What the database knows of the tenant, and what the readers make of it. */
async function readAll(db: TenantDb, inboxTrade: string | null) {
  const business = await readBusiness(db, { categories: KNOWLEDGE_CATEGORIES });
  const entity = await defaultEntity(db);
  if (entity === null) throw new Error('the tenant has no entity');
  return { business, entity, answers: answersOf({ ...business, entity, inboxTrade }) };
}

function expectAnswers(answers: Answers, facts: readonly BusinessFact[], one: BusinessCase) {
  const { expected } = one;
  expect(answers.language).toBe(expected.language);
  expect(answers.what?.value.startsWith(expected.what?.starts ?? '?')).toBe(true);
  for (const part of expected.what?.holds ?? []) expect(answers.what?.value).toContain(part);
  expect(answers.customers?.value ?? null).toBe(expected.customers);
  expect(answers.trade.kind).toBe(expected.kind);
  expect(answers.trade.restricted).toEqual(expected.restricted);
  expect(answers.brands.toSorted()).toEqual(expected.brands.toSorted());
  const offer = answers.offer && { factId: answers.offer.factIds[0], text: answers.offer.value };
  expect(offer).toEqual(expected.offer);
  const proven = answers.proven.map(({ value }) => value);
  expect(proven).toEqual(expect.arrayContaining(expected.proven.must));
  for (const never of expected.proven.never) expect(proven.join('\n')).not.toContain(never);
  // No text of these businesses holds a person where the brief reads it.
  const texts = (category: string) =>
    facts
      .filter((fact) => fact.category === category)
      .map(({ id, title, content }) => ({ factId: id, title, text: content }));
  expect(answers.services).toEqual(texts('services'));
  expect(answers.areas).toEqual(texts('service_area'));
  for (const { factId, quote, place, holds } of expected.quotes) {
    const fact = facts.find(({ id }) => id === factId);
    expect(fact && quoteHolds(fact, quote, place), `${quote}, ${place.city}`).toBe(holds);
  }
}

async function taken(db: TenantDb, now: string): Promise<Held> {
  const got = await takeRun(db, actor, { now });
  if (got === null) throw new Error('the run was not given');
  return { runId: got.run.id, leaseId: got.leaseId };
}

const asJson = (value: unknown): JsonObject => JSON.parse(JSON.stringify(value));

/** A whole run: opened, three stages that each find and leave the answers, the end with the state. */
async function carry(db: TenantDb, answers: Answers) {
  const stored = asJson(answers);
  const mark = newId();
  const waits: Also = async (tx) => {
    await patchPlannerState(tx, () => ({ pending: [{ cause: 'start', mark }] }), at(0));
  };
  const { run, opened } = await openRun(db, actor, {
    ...{ cause: 'start', causeMark: mark, stage: 'gather', now: at(0) },
    also: waits,
  });
  expect(opened).toBe(true);
  expect((await readPlannerState(db)).pending).toEqual([{ cause: 'start', mark }]);

  const stages = ['gather', 'ask', 'texts', 'finish'] as const;
  let work: JsonObject = {};
  for (const [n, stage] of stages.slice(0, 3).entries()) {
    const held = await taken(db, at(10 * n + 1));
    expect(await openRunOf(db)).toMatchObject({ id: run.id, stage, work });
    if (stage === 'ask') {
      expect(await countAsk(db, actor, { ...held, most: 25, now: at(10 * n + 2) })).toBe(true);
    }
    work = { ...work, [stage]: stored };
    const next = { stage: stages[n + 1] ?? '', work, now: at(10 * n + 3) };
    expect(await storeStage(db, actor, { ...held, ...next })).toBe('stored');
  }

  const held = await taken(db, at(40));
  expect(await openRunOf(db)).toMatchObject({ stage: 'finish', work, asks: 1, attempt: 1 });
  const last = { run: run.id, areas: stored.areas ?? [] };
  const settles: Also = async (tx) => {
    await patchPlannerState(tx, () => ({ pending: [], last, monthDone: '2026-12' }), at(41));
  };
  const end = { status: 'done', error: null, summary: { answers: stored }, now: at(41) } as const;
  expect(await endRun(db, actor, { ...held, ...end, also: settles })).toBe('stored');
  expect(await openRunOf(db)).toBeNull();
  const ended = await lastRun(db);
  const state = await readPlannerState(db);
  expect(ended).toMatchObject({ id: run.id, status: 'done', work: { answers: stored } });
  expect(state).toMatchObject({ pending: [], last, monthDone: '2026-12', version: 0 });
  return { ended, state, held };
}

describe('each invented business, from the database to the end of a run', () => {
  it.each(businessCases().map((one) => [one.id, withIds(one)] as const))('%s', async (_id, one) => {
    const { db } = await store(one);
    const { business, entity, answers } = await readAll(db, one.inboxTrade);
    expect(byId(business.facts)).toEqual(byId(one.facts));
    expect(business.website).toEqual({
      url: `${one.website}/`,
      host: new URL(one.website ?? '').hostname,
    });
    expect(business.pages.map(({ url }) => url).sort()).toEqual(one.pages.toSorted());
    const { name, legalName, country, address } = entity;
    expect({ name, legalName, country, address }).toEqual(one.entity);

    expectAnswers(answers, business.facts, one);
    expect(answers.place).not.toBeNull();
    // The same as from the file, whatever order the database gives the facts in.
    const file = answersOf({
      facts: one.facts,
      pages: one.pages.map((url) => ({ url })),
      entity: one.entity as Entity,
      inboxTrade: one.inboxTrade,
    });
    const inOrder = (all: Answers) => ({
      ...all,
      proven: all.proven.toSorted((a, b) => (a.value < b.value ? -1 : 1)),
      pages: all.pages.map(({ url }) => url).sort(),
    });
    expect(inOrder(answers)).toEqual(inOrder(file));

    await carry(db, answers);
  });
});

/** The plumber again, somewhere else: another name, other towns, prices, brands and customers. */
const ELSEWHERE = {
  ...{ Tidewell: 'Marrowby', tidewell: 'marrowby', Marlin: 'Juniper', Tampa: 'Boise' },
  ...{ Brandon: 'Nampa', Petersburg: 'Anthony', Miami: 'Reno', Florida: 'Idaho', FL: 'ID' },
  ...{ 33602: '83702', 48213: '59107', $89: '$76', $149: '$158', 212: '307', 1998: '2003' },
  ...{ Carla: 'Rosa', Mendez: 'Linares', Norvane: 'Kelbrook', Aquastead: 'Dunmere' },
  ...{ Bellmore: 'Ostrand', '4.8': '4.6', 'burst pipes': 'frozen lines' },
};

describe('two plumbers at once', () => {
  const wordsOf = (value: unknown) =>
    new Set(JSON.stringify(value).match(/[\p{L}\p{N}][\p{L}\p{N}.]*/gu));

  it('no word of one comes out of the other, though their facts have the same ids', async () => {
    const file = caseFiles('businesses').find((one) => one.file === 'plumber.json');
    const here = JSON.stringify(file?.data);
    const there = Object.entries(ELSEWHERE).reduce(
      (text, [from, to]) => text.replaceAll(from, to),
      here,
    );
    const plumber = readCase(JSON.parse(here));
    const ids = new Map(plumber.facts.map(({ id }) => [id, newId()]));
    const both = [withIds(plumber, ids), withIds(readCase(JSON.parse(there)), ids)] as const;

    const seen = await Promise.all(
      both.map(async (one) => {
        const { db } = await store(one);
        const { business, answers } = await readAll(db, one.inboxTrade);
        expectAnswers(answers, business.facts, one);
        return { db, all: { business, answers, ...(await carry(db, answers)) } };
      }),
    );

    for (const [mine, theirs] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const [own, other] = [seen[mine], seen[theirs]];
      if (!own || !other) throw new Error('a tenant is missing');
      const ofOther = wordsOf(both[theirs]);
      const foreign = [...ofOther].filter((word) => !wordsOf(both[mine]).has(word));
      const mustNotStand = foreign.filter((word) => wordsOf(other.all).has(word));
      expect(mustNotStand.length).toBeGreaterThan(15);
      const words = wordsOf(own.all);
      expect(mustNotStand.filter((word) => words.has(word))).toEqual([]);

      const { runId, leaseId } = other.all.held;
      expect(await readRun(own.db, runId)).toBeNull();
      const stolen = { runId, leaseId, stage: 'ask', work: {}, now: at(50) };
      expect(await storeStage(own.db, actor, stolen)).toBe('lost');
      expect((await lastRun(own.db))?.id).toBe(own.all.held.runId);
    }
  });
});

describe('a business with a name of its own that is no brand', () => {
  it.each([
    ['of more than 40 characters', 'Oswaldo Prieto Family Heating and Cooling of Tampa'],
    ['written in another way', 'Dr. Osgood Dental'],
  ])('%s: what it says of itself stays', async (_how, legalName) => {
    const own = [
      { id: newId(), category: 'services', content: `${legalName} helps you.` },
      { id: newId(), category: 'differentiators', content: `${legalName}, 20 years in business.` },
    ];
    const { db } = await store({
      entity: { name: 'Dr Osgood Dental', legalName, country: 'US', address: { city: 'Tampa' } },
      website: 'https://own-name.example',
      pages: [],
      facts: own.map((fact) => ({ ...fact, title: 'About us', byPerson: true })),
    });
    const { answers } = await readAll(db, null);
    expect(answers.brands).not.toContain(legalName);
    expect(answers.what?.value).toBe(`About us. ${legalName} helps you.`);
    expect(answers.services.map(({ text }) => text)).toEqual([`${legalName} helps you.`]);
    expect(answers.proven.map(({ value }) => value)).toEqual([
      `${legalName}, 20 years in business`,
    ]);
  });
});

describe('a tenant whose facts are full of names', () => {
  /** The rows of "Tightened", points 4 and 5, and what of each category has to stay. */
  const PLANTED: Record<string, readonly string[]> = {
    services: [
      ...['Oswaldo Prieto, Master Plumber', 'Haircuts by the Oswaldo Prieto', 'Oswaldo Prieto'],
      ...['Oswaldo de la Vega corta el pelo.', 'Our owner Oswaldo cuts hair.', 'Call 5550142.'],
      ...['Marion Prieto cuts hair.', 'We cut hair in Marion.', 'Kitchen Remodeling'],
    ],
    service_area: [
      ...['We serve Oswaldo Prieto.', 'Se atiende a Oswaldo Prieto.', 'Oswaldo Prieto, Tampa'],
      ...['Talk directly to Oswaldo Prieto.', 'Oswaldo Prieto'],
      'We serve Ponte Quinta and Tampa.',
    ],
    brands: [
      ...['Recommended by Oswaldo Prieto.', 'Recomendado por Oswaldo Prieto.'],
      ...['Tested by Oswaldo Prieto.', 'Our installer Oswaldo Prieto knows Norvane.'],
      'Oswaldo Prieto recommends Norvane.',
      'We install Aquastead and Bellmore, recommended by Oswaldo Prieto and Quince Vane.',
      'Made by Suncrest Thermal. We sell John Deere.',
    ],
    differentiators: [
      'Oswaldo de la Vega tiene 20 años de experiencia.',
      'Our founder, Oswaldo, has 20 years of experience.',
      ...['Trust in Oswaldo Prieto, 5 stars.', 'Serving Round Rock since 1998.'],
    ],
    reviews: ['April Jones was happy, 5 stars.', 'Rated 4.9 by 208 customers.'],
    pricing: ['Oswaldo Prieto Cuts Hair From $49', 'Kitchen Remodeling From $900'],
  };

  it('none of them comes out of a reader', async () => {
    const facts = Object.entries(PLANTED).flatMap(([category, texts]) =>
      texts.flatMap((text) => [
        { id: newId(), category, title: 'About us', content: text, byPerson: false },
        // As a title too, where one is read.
        ...(category === 'services' || category === 'service_area'
          ? [{ id: newId(), category, title: text, content: 'Ask us.', byPerson: true }]
          : []),
      ]),
    );
    const { db } = await store({
      entity: {
        name: 'Garcia Plumbing',
        legalName: 'Garcia Plumbing LLC',
        country: 'US',
        address: { city: 'Marion', region: 'OH' },
      },
      website: 'https://garcia-plumbing.example',
      pages: ['', 'drains', 'dr-osgood', 'team', 'team/maria-lopez'].map(
        (path) => `https://garcia-plumbing.example/${path}`,
      ),
      facts,
    });
    const { business, answers } = await readAll(db, null);
    expect(business.facts).toHaveLength(facts.length);

    const { ended, state } = await carry(db, answers);
    for (const all of [answers, ended, state]) {
      expect(JSON.stringify(all)).not.toMatch(
        /oswaldo|prieto|vega|april|jones|quince|vane\b(?<!norvane)|osgood|maria|lopez|5550142/i,
      );
    }
    // What stands beside them is still there, so the readers did read.
    expect(answers.brands).toEqual([
      ...['Garcia Plumbing', 'Garcia Plumbing LLC'],
      ...['Aquastead', 'Bellmore', 'Suncrest Thermal', 'John Deere'],
    ]);
    expect(answers.what?.value).toContain('We cut hair in Marion.');
    expect(answers.what?.value).toContain('Kitchen Remodeling');
    expect(answers.areas.map(({ text }) => text)).toContain('We serve Ponte Quinta and Tampa.');
    expect(answers.proven.map(({ value }) => value).sort()).toEqual([
      ...['Kitchen Remodeling From $900', 'Rated 4.9 by 208 customers'],
      'Serving Round Rock since 1998',
    ]);
    expect(answers.pages.map(({ url }) => new URL(url).pathname)).toEqual(['/', '/drains']);
  });
});
