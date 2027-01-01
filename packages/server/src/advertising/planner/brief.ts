// The brief (Q41.1405): what the platform knows of a business and may use for an advertisement, each
// value with where it came from. Nobody is asked, no model and no person, and nothing is written.
//
// Which facts may be known is decided in `knowledge.ts`; what of them is no person's, in
// `persons.ts`. Everything that is stored or sent later comes from here, so a text of a fact leaves
// this file only without its persons, and beside the id of its fact.
import { createHash } from 'node:crypto';
import type { Category, Goal, PlanPlace } from '@erp/ads';
import { type JsonObject, platformApi, type TenantDb } from '@erp/db';
import { comparable, KNOWLEDGE_CATEGORIES } from '@erp/knowledge';
import { defaultEntity, type LegalEntity } from '@erp/records/entities';
import { z } from 'zod';
import { readAiSettings } from '../../inbox/ai/settings.ts';
import { entityName } from '../../money/entity-names.ts';
import {
  brandsIn,
  customersOf,
  cutAtWord,
  type FactLanguage,
  languageOf,
  whatOf,
} from './facts.ts';
import { type BusinessFact, type BusinessKnowledge, readBusiness } from './knowledge.ts';
import { isPersonPage, personsBy, withoutPersonsIn } from './persons.ts';
import { ENGLISH_SPEAKING } from './place-names.ts';
import { type NamedArea, placesFrom, placesOfStaff } from './places.ts';
import { offerOf, provenIn } from './proven.ts';
import { passagesOf, smallWordsIn } from './sentences.ts';
import { type PlannerState, readPlannerState } from './state.ts';
import { type BusinessKind, findTrade, type TradeHit } from './trades.ts';

/** Where a value came from. A later source of facts adds its word here. */
export type BriefSource = 'knowledge' | 'organization' | 'crm' | 'staff' | 'guess';

export interface AdBrief {
  what: string;
  where: PlanPlace[];
  customers: string;
  goal: Goal;
  /** BCP 47; `und`: unknown, or one we do not support. */
  language: string;
  websiteUrl: string;
  offer: string | null;
  phone: string | null;
  proven: string[];
  brands: string[];
  otherBrands: string[];
  categories: Category[];
  fileIds: string[];
  /**
   * Where each value came from, for staff; a member without a value has none. An entry of a list
   * that came from elsewhere than its list has its own, by its place: `brands.2`.
   */
  sources: Readonly<Record<string, BriefSource>>;
}

type Member = Exclude<keyof AdBrief, 'sources'>;
/** What staff set; null, like a missing member, leaves it to the rules. */
export type BriefValues = { readonly [K in Member]?: AdBrief[K] | null };

export interface GatheredBrief {
  brief: AdBrief;
  /** The ids of the facts behind each value, for staff. The language is that of all facts. */
  facts: Record<string, string[]>;
  kind: BusinessKind;
  /** Null: no clear answer. */
  language: FactLanguage | null;
  // Numbered, because an answer of the AI names numbers: they hold for as long as this is stored.
  services: { n: number; title: string; text: string; factId: string }[];
  pages: { n: number; path: string; url: string }[];
  areaFacts: { n: number; text: string; factId: string }[];
  /** For staff: how much did not fit, and the places whose English name we do not know, as read. */
  leftOut: { services: number; pages: number; areaFacts: number; places: string[] };
  /** Over what may change a plan: no id, no source, no order of the facts. */
  hash: string;
}

// --- What is known -------------------------------------------------------------------------------

/**
 * All facts a brief is made of, with the website: the one place where a second source comes in,
 * which then fills only what all before it left empty.
 */
const factsFor = (db: TenantDb): Promise<BusinessKnowledge> =>
  readBusiness(db, { categories: KNOWLEDGE_CATEGORIES });

const byUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * The one order every reader gets: what a person of the tenant gave first, then by the words. Never
 * by id, so that the same facts always give the same brief.
 */
const inOrder = (a: BusinessFact, b: BusinessFact) =>
  Number(b.byPerson) - Number(a.byPerson) ||
  byUnit(a.category, b.category) ||
  byUnit(a.title, b.title) ||
  byUnit(a.content, b.content);

interface Known extends BusinessKnowledge {
  entity: LegalEntity | null;
  /** The entity's name, or the workspace's. */
  name: string;
  inboxTrade: string | null;
}

async function readKnown(db: TenantDb): Promise<Known> {
  const [business, entity, ai] = await Promise.all([
    factsFor(db),
    defaultEntity(db),
    readAiSettings(db),
  ]);
  const workspace = entity?.name ? '' : (await platformApi().email_tenant_info(db.tenantId)).name;
  return {
    ...business,
    facts: business.facts.toSorted(inOrder),
    entity,
    name: entityName(entity ?? { name: '' }, workspace),
    inboxTrade: ai.settings.playbook.trade || null,
  };
}

// --- Limits --------------------------------------------------------------------------------------

/** The whole result stays below this as JSON, whatever the facts hold. */
const MOST_BYTES = 128 * 1024;
/** Entries, characters of each, and bytes of them all. */
const SERVICES = { most: 40, longest: 600, bytes: 32_000 };
const AREA_FACTS = { most: 20, longest: 1_000, bytes: 24_000 };
const PAGES = { most: 60, bytes: 12_000 };
const PROVEN = { most: 100, bytes: 16_000 };
const BRANDS = { most: 60, bytes: 4_000 };
const PLACES = { most: 100, bytes: 14_000 };
const UNKNOWN_PLACES = { most: 20, bytes: 2_000 };

const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** The first entries that fit, and how many bytes they take. */
function fitting<T>(all: readonly T[], { most, bytes }: { most: number; bytes: number }) {
  const kept: T[] = [];
  let taken = 0;
  for (const one of all) {
    if (kept.length === most) break;
    const size = bytesOf(one) + 1;
    if (taken + size > bytes) continue;
    taken += size;
    kept.push(one);
  }
  return { kept, taken };
}

// --- The members ---------------------------------------------------------------------------------

/** Whom a business of this kind serves, when its facts do not say. */
const CUSTOMERS: Record<BusinessKind, Record<'en' | 'es', string>> = {
  urgent: { en: 'people who need help soon', es: 'personas que necesitan ayuda pronto' },
  firms: { en: 'businesses', es: 'empresas' },
  shop: { en: 'online shoppers', es: 'personas que compran en línea' },
  other: { en: 'people nearby', es: 'personas de la zona' },
};

/** The inbox's own trade is no fact: what it decided came from the settings of the tenant. */
const sourceOf = (hits: readonly TradeHit[]): BriefSource =>
  hits.some(({ factId }) => factId !== null) ? 'knowledge' : 'organization';
const idsOf = (hits: readonly TradeHit[]) => [
  ...new Set(hits.flatMap(({ factId }) => (factId === null ? [] : [factId]))),
];

/** The language of a value of staff: "es-MX" is Spanish. */
function languageSet(tag: string): FactLanguage {
  const [primary = ''] = tag.toLowerCase().split('-');
  return primary === 'en' || primary === 'es' ? primary : 'other';
}

/** The address of a page as it is judged: its path, and what its query names. */
function pageOf(url: string): { path: string; judged: string } | null {
  const parsed = URL.parse(url);
  if (parsed === null) return null;
  const { pathname, search } = parsed;
  return {
    path: pathname + search,
    judged: `${pathname}/${search.replaceAll(/[?&=+]/g, '/')}`,
  };
}

function hashOf({
  brief,
  kind,
  language,
  services,
  pages,
  areaFacts,
}: Omit<GatheredBrief, 'hash'>) {
  const sorted = (list: readonly unknown[]) => list.map((one) => JSON.stringify(one)).sort(byUnit);
  const { what, where, customers, goal, websiteUrl, offer, phone } = brief;
  const { proven, brands, otherBrands, categories, fileIds } = brief;
  const parts = [
    ...[kind, language, brief.language, what, customers, goal, websiteUrl, offer, phone],
    sorted(
      where.map((place) => [
        ...[place.country, place.region, place.city, place.postalCode],
        ...[place.radiusKm, place.latitude, place.longitude],
      ]),
    ),
    ...[proven, brands, otherBrands, categories, fileIds].map(sorted),
    sorted(services.map(({ title, text }) => [title, text])),
    sorted(pages.map(({ url }) => url)),
    sorted(areaFacts.map(({ text }) => text)),
  ];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

/** The brief of what is known. Pure. */
function briefOf(known: Known, values: BriefValues, areas: readonly NamedArea[]): GatheredBrief {
  const { facts, website, entity } = known;
  const { country = null, address = {} } = entity ?? {};
  const own = [known.name, entity?.legalName ?? ''].filter((name) => name.trim() !== '');
  const listed = brandsIn(facts, own);
  // A brand has at most 40 characters and one way to write it; the business's own names have both.
  const names = [...new Set([...own, ...listed])];
  // The city belongs to what is said of the services, and to nothing else.
  const city = address.city?.trim();
  const withCity = city ? [...names, city] : names;

  const sources: Record<string, BriefSource> = {};
  const behind: GatheredBrief['facts'] = {};
  /** What staff set, else what we found: `source` is missing where there is no value. */
  const member = <K extends Member>(
    name: K,
    ours: () => { value: AdBrief[K]; source?: BriefSource; factIds?: readonly string[] },
  ): AdBrief[K] => {
    const set = values[name];
    if (set !== undefined && set !== null) {
      sources[name] = 'staff';
      return set as AdBrief[K];
    }
    const { value, source, factIds = [] } = ours();
    if (source) sources[name] = source;
    if (factIds.length > 0) behind[name] = [...new Set(factIds)];
    return value;
  };

  // Texts of facts, without persons. `known` is made once, over all facts.
  const smallWords = smallWordsIn(
    facts.flatMap((fact) => {
      const { title, content } = passagesOf(fact);
      return [title.text, content.text];
    }),
  );
  const textsOf = (kind: 'services' | 'service_area', allowed: readonly string[]) => {
    const persons = personsBy({ kind, names: allowed, known: smallWords });
    return facts
      .filter(({ category }) => category === kind)
      .map((fact) => {
        const { title, content } = passagesOf(fact);
        return {
          fact,
          title: withoutPersonsIn(title, persons).trim(),
          text: withoutPersonsIn(content, persons).trim(),
        };
      });
  };
  const isLeft = ({ title, text }: { title: string; text: string }) => title !== '' || text !== '';
  const serviceTexts = textsOf('services', withCity).filter(isLeft);
  const areaTexts = textsOf('service_area', names);

  const trade = findTrade({ facts, inboxTrade: known.inboxTrade });
  const read = languageOf(facts);
  const assumed = read ?? (country !== null && ENGLISH_SPEAKING.has(country) ? 'en' : null);
  const language = values.language ? languageSet(values.language) : assumed;
  const ourLanguage = language === 'es' ? 'es' : 'en';
  const leftOut: GatheredBrief['leftOut'] = { services: 0, pages: 0, areaFacts: 0, places: [] };

  const categories = member('categories', () => {
    const hits = trade.hits.filter(({ list }) => trade.restricted.some((one) => one === list));
    return trade.restricted.length === 0
      ? { value: [] }
      : { value: trade.restricted, source: sourceOf(hits), factIds: idsOf(hits) };
  });
  const brief: Omit<AdBrief, 'sources'> = {
    what: member('what', () => {
      const what = whatOf(facts, withCity);
      return what ? { ...what, source: 'knowledge' } : { value: '' };
    }),
    where: values.where
      ? placesOfStaff(member('where', () => ({ value: [] })))
      : member('where', () => {
          const found = placesFrom({
            ...{ address, country, areas, restricted: categories.length > 0 },
            areaFacts: areaTexts.map(({ fact, text }) => ({
              ...{ id: fact.id, title: fact.title, content: fact.content },
              withoutPersons: text,
            })),
          });
          leftOut.places = fitting(found.unknown, UNKNOWN_PLACES).kept;
          const { kept: value } = fitting(found.places, PLACES);
          const ids = value.map((place) => found.factIds[found.places.indexOf(place)] ?? null);
          const source = ids[0] === null ? 'organization' : 'knowledge';
          ids.forEach((id, at) => {
            if (id !== null && source === 'organization') sources[`where.${at}`] = 'knowledge';
          });
          const factIds = ids.filter((id) => id !== null);
          return value.length === 0 ? { value } : { value, source, factIds };
        }),
    customers: member('customers', () => {
      const shown = customersOf(facts, ourLanguage);
      if (shown) return { ...shown, source: 'knowledge' };
      return { value: CUSTOMERS[trade.kind][ourLanguage], source: 'guess' };
    }),
    goal: member('goal', () => {
      if (trade.kind !== 'shop') return { value: 'leads', source: 'guess' };
      const hits = trade.hits.filter(({ list }) => list === 'shop');
      return { value: 'sales', source: sourceOf(hits), factIds: idsOf(hits) };
    }),
    language: member('language', () => {
      if (assumed === null || assumed === 'other') return { value: 'und' };
      return { value: assumed, source: read === null ? 'guess' : 'knowledge' };
    }),
    websiteUrl: member('websiteUrl', () =>
      website?.url.startsWith('https://')
        ? { value: website.url, source: 'knowledge' }
        : { value: '' },
    ),
    offer: member('offer', () => {
      const offer = offerOf(facts, names);
      return offer ? { ...offer, source: 'knowledge' } : { value: null };
    }),
    phone: member('phone', () => ({ value: null })),
    proven: member('proven', () => {
      const { kept } = fitting(provenIn(facts, names, PROVEN.most), PROVEN);
      const value = kept.map((one) => one.value);
      if (value.length === 0) return { value };
      return { value, source: 'knowledge', factIds: kept.flatMap(({ factIds }) => factIds) };
    }),
    brands: member('brands', () => {
      const { kept: value } = fitting(listed, BRANDS);
      const ours = new Set(own.map(comparable));
      const others = new Set(value.map(comparable).filter((name) => !ours.has(name)));
      const source = ours.has(comparable(value[0] ?? '')) ? 'organization' : 'knowledge';
      value.forEach((name, at) => {
        if (source === 'organization' && others.has(comparable(name))) {
          sources[`brands.${at}`] = 'knowledge';
        }
      });
      const factIds = facts
        .filter((fact) => brandsIn([fact], []).some((name) => others.has(comparable(name))))
        .map(({ id }) => id);
      return value.length === 0 ? { value } : { value, source, factIds };
    }),
    otherBrands: member('otherBrands', () => ({ value: [] })),
    categories,
    fileIds: member('fileIds', () => ({ value: [] })),
  };

  // What is left of the room goes to the lists, the services first.
  const gathered: Omit<GatheredBrief, 'hash'> = {
    brief: { ...brief, sources },
    facts: behind,
    kind: trade.kind,
    language,
    ...{ services: [], pages: [], areaFacts: [], leftOut },
  };
  /** Besides the lists: the hash, and the numbers of what was left out. */
  const REST = 200;
  let room = MOST_BYTES - bytesOf(gathered) - REST;
  const numbered = <T extends object>(
    all: readonly T[],
    limit: { most: number; bytes: number },
  ) => {
    const { kept, taken } = fitting(
      all.map((one, at) => ({ n: at + 1, ...one })),
      { most: limit.most, bytes: Math.min(limit.bytes, room) },
    );
    room -= taken;
    return kept.map((one, at) => ({ ...one, n: at + 1 }));
  };

  gathered.services = numbered(
    serviceTexts.map(({ fact, title, text }) => ({
      title,
      text: cutAtWord(text, SERVICES.longest - title.length),
      factId: fact.id,
    })),
    SERVICES,
  );
  leftOut.services = serviceTexts.length - gathered.services.length;

  const ofAreas = areaTexts.filter(isLeft);
  gathered.areaFacts = numbered(
    ofAreas.map(({ fact, title, text }) => ({
      // The title stands above, as a heading: it may say that these are not served.
      text: cutAtWord([title, text].filter(Boolean).join('\n'), AREA_FACTS.longest),
      factId: fact.id,
    })),
    AREA_FACTS,
  );
  leftOut.areaFacts = ofAreas.length - gathered.areaFacts.length;

  const pages = known.pages.flatMap(({ url }) => {
    const page = pageOf(url);
    return page && !isPersonPage(page.judged, names) ? [{ path: page.path, url }] : [];
  });
  gathered.pages = numbered(pages, PAGES);
  leftOut.pages = pages.length - gathered.pages.length;

  return { ...gathered, hash: hashOf(gathered) };
}

// --- For the run, and for others -----------------------------------------------------------------

/**
 * Everything a run of the planner works with, to be stored once and read from there. `areas` are
 * places the AI named; each is judged again by today's facts.
 */
export async function gather(
  db: TenantDb,
  input: { values: BriefValues; areas?: readonly NamedArea[] },
): Promise<GatheredBrief> {
  return briefOf(await readKnown(db), input.values, input.areas ?? []);
}

const name = z.string().nullable();
const namedArea = z.object({
  ...{ factId: z.string(), quote: z.string() },
  ...{ region: name, city: name, postalCode: name },
});
/** The areas a run left in `last`; what has another shape is none. */
export const areasIn = ({ areas }: JsonObject): NamedArea[] =>
  (Array.isArray(areas) ? areas : []).flatMap((one) => namedArea.safeParse(one).data ?? []);

/** What staff set in the row of the planner; their files stand in `media`. */
export function valuesIn({ values, media }: Pick<PlannerState, 'values' | 'media'>): BriefValues {
  const ids = media.flatMap((file) => z.object({ fileId: z.string() }).safeParse(file).data ?? []);
  // The shape was checked when staff saved it; the store holds it as it was.
  const set = values as BriefValues;
  return ids.length === 0 ? set : { ...set, fileIds: ids.map(({ fileId }) => fileId) };
}

/**
 * The brief for other parts: with what staff set and the places the last run proved. No request to
 * a model and no write; what is missing is an empty text or list.
 */
export async function gatherBrief(db: TenantDb): Promise<AdBrief> {
  const state = await readPlannerState(db);
  return (await gather(db, { values: valuesIn(state), areas: areasIn(state.last) })).brief;
}
