// Q41.1014 and Q41.1018: whom an ad group reaches. A plan's places, people and languages become
// LinkedIn's targeting, or `targetingCriteria` throws: nothing of them is dropped or guessed.
import { parsing, unreadable } from './errors.ts';
import { elementsOf, isObject, readJson } from './json.ts';
import { MAX_RESPONSE, restRequest } from './request.ts';
import { record, value } from './restli.ts';
import locales from './vendor/locales.json' with { type: 'json' };
import type { WireCategory, WireOperation, WirePlace, WireTarget, WireTargeting } from './wire.ts';

type Kind = 'place' | WireTarget['facet'];
interface Facet {
  name: string;
  /** The only form of its values. Of another form LinkedIn reaches other people, or answers 400. */
  urn: RegExp;
  /** False: LinkedIn cannot search in the facet, only give all of it. */
  typeahead: boolean;
}

/** The one table of facets, for targets, places and excluded places. */
const FACETS: Readonly<Record<Kind, Facet>> = {
  // Countries, states and regions have older forms too; LinkedIn refuses them since 31 August 2026.
  place: { name: 'locations', urn: /^urn:li:geo:[0-9]{1,30}$/, typeahead: true },
  interest: { name: 'interests', urn: /^urn:li:interest:[0-9]{1,30}$/, typeahead: true },
  industry: { name: 'industries', urn: /^urn:li:industry:[0-9]{1,30}$/, typeahead: true },
  job_function: { name: 'jobFunctions', urn: /^urn:li:function:[0-9]{1,30}$/, typeahead: false },
  seniority: { name: 'seniorities', urn: /^urn:li:seniority:[0-9]{1,30}$/, typeahead: false },
  firm_size: {
    name: 'staffCountRanges',
    urn: /^urn:li:staffCountRange:\([0-9]{1,10},[0-9]{1,10}\)$/,
    typeahead: false,
  },
  // LinkedIn documents no finder for it: a refusal is an error (WIRE_NOTES).
  audience: {
    name: 'audienceMatchingSegments',
    urn: /^urn:li:adSegment:[0-9]{1,30}$/,
    typeahead: true,
  },
};

function facetOf(kind: Kind): Facet {
  if (!Object.hasOwn(FACETS, kind)) throw new TypeError('LinkedIn has no facet of this kind');
  return FACETS[kind];
}
const facetUrn = (name: string) => `urn:li:adTargetingFacet:${name}`;

/** The id as it is, when it is a URN of the facet. */
function checked(kind: Kind, id: string): string {
  if (typeof id !== 'string' || !facetOf(kind).urn.test(id)) {
    throw new TypeError(`Not the URN of a value of LinkedIn's facet ${facetOf(kind).name}`);
  }
  return id;
}

function placeUrn(place: WirePlace): string {
  if (place.kind !== 'platform') throw new TypeError('LinkedIn has no places by radius');
  return checked('place', place.id);
}

// ---------- languages ----------

/** Tags of BCP 47 have no case. */
const LOCALES = new Map(Object.entries(locales).map(([tag, word]) => [tag.toLowerCase(), word]));

/** LinkedIn's word, `en_US`. */
function localeWord(language: string): string {
  const word = LOCALES.get(language.toLowerCase());
  if (word === undefined) throw new TypeError('LinkedIn has no locale for this language');
  return word;
}

/** The field `locale` of an ad group, for its first language; English when there is none. */
export function localeOf(language = 'en'): { country: string; language: string } {
  const word = localeWord(language);
  return { country: word.slice(3), language: word.slice(0, 2) };
}

// ---------- people ----------

const NO_LIMIT = 2_147_483_647;
const AGES = [
  [18, 24],
  [25, 34],
  [35, 54],
  [55, NO_LIMIT],
] as const;

/** Every range that holds an age within the limits; without limits none. */
function ageRanges(min: number | null, max: number | null): string[] {
  if (min === null && max === null) return [];
  if (![min, max].every((age) => age === null || Number.isSafeInteger(age))) {
    throw new TypeError('An age limit is a whole number or null');
  }
  const from = min ?? 0;
  const to = max ?? NO_LIMIT;
  const ranges = AGES.filter(([first, last]) => from <= last && first <= to);
  if (from > to || ranges.length === 0) {
    throw new TypeError("The age limits hold none of LinkedIn's ranges, which start at 18");
  }
  return ranges.map(([first, last]) => `urn:li:ageRange:(${first},${last})`);
}

function genders(gender: WireTargeting['gender']): string[] {
  switch (gender) {
    case 'all':
      return [];
    case 'female':
      return ['urn:li:gender:FEMALE'];
    case 'male':
      return ['urn:li:gender:MALE'];
    default:
      throw new TypeError('The gender is not all, female or male');
  }
}

/** Advertising for these may not choose people by age or gender. */
const PROTECTED: readonly WireCategory[] = ['housing', 'employment', 'credit'];
const CATEGORIES: readonly WireCategory[] = [...PROTECTED, 'political'];

// ---------- the targeting ----------

/** The values by the URN of their facet; any one of them is enough. */
type AnyOf = { or: Record<string, string[]> };
interface TargetingCriteria {
  include: { and: AnyOf[] };
  exclude?: AnyOf;
}

const anyOf = (name: string, urns: readonly string[]): AnyOf => ({
  or: { [facetUrn(name)]: [...new Set(urns)] },
});

/** The value of `targetingCriteria`. What LinkedIn cannot do exactly is a `TypeError`. */
export function targetingCriteria(
  targeting: WireTargeting,
  categories: readonly WireCategory[],
): TargetingCriteria {
  const { places, excludedPlaces, languages, ageMin, ageMax, gender, targets } = targeting;
  if (places.length === 0) throw new TypeError('The targeting has no place');
  // A word nobody knows could be one that protects people, or a political one.
  if (!categories.every((c) => CATEGORIES.includes(c)))
    throw new TypeError('A category is not known');
  const ages = ageRanges(ageMin, ageMax);
  const people = genders(gender);
  if (ages.length + people.length > 0 && categories.some((c) => PROTECTED.includes(c))) {
    throw new TypeError('Housing, employment and credit allow no limit by age or gender');
  }
  const and = [
    anyOf(FACETS.place.name, places.map(placeUrn)),
    anyOf(
      'interfaceLocales',
      (languages.length === 0 ? ['en'] : languages).map((l) => `urn:li:locale:${localeWord(l)}`),
    ),
  ];
  if (ages.length > 0) and.push(anyOf('ageRanges', ages));
  if (people.length > 0) and.push(anyOf('genders', people));
  const byFacet = new Map<string, string[]>();
  for (const { facet, id } of targets) {
    const { name } = facetOf(facet);
    // A place among the targets would widen or narrow the places.
    if (name === FACETS.place.name) throw new TypeError('A place is not a target');
    byFacet.set(name, [...(byFacet.get(name) ?? []), checked(facet, id)]);
  }
  for (const [name, urns] of byFacet) and.push(anyOf(name, urns));
  const criteria = { include: { and } };
  return excludedPlaces.length === 0
    ? criteria
    : { ...criteria, exclude: anyOf(FACETS.place.name, excludedPlaces.map(placeUrn)) };
}

// ---------- findTargets ----------

const MAX_ROWS = 100;

type Found = { id: string; label: string };

export const findTargets: WireOperation<
  { query: string; kind: Kind; country: string | null },
  Found[]
> = {
  effect: 'read',
  build: (_, input) => {
    const { name, typeahead } = facetOf(input.kind);
    const query = input.query.trim();
    const search = typeahead && query !== '';
    return restRequest({
      method: 'GET',
      path: ['adTargetingEntities'],
      query: [
        ['q', value(search ? 'typeahead' : 'adTargetingFacet')],
        ['queryVersion', value('QUERY_USES_URNS')],
        ['facet', value(facetUrn(name))],
        ...(search ? [['query', value(query)] as const] : []),
        [
          'locale',
          record([
            ['language', value('en')],
            ['country', value('US')],
          ]),
        ],
      ],
      // LinkedIn has no pages here and names no greatest number of rows.
      maxResponseBytes: MAX_RESPONSE,
    });
  },
  parse: parsing([200], (_, input, { body }) => {
    const json = readJson(body);
    if (!json.ok) return unreadable('The answer with the targets is not JSON');
    const found: Found[] = [];
    for (const element of elementsOf(json.value)) {
      const { urn: id, name: label } = isObject(element) ? element : {};
      if (typeof id !== 'string' || id === '' || typeof label !== 'string' || label === '') {
        return unreadable('A target has no URN or no name');
      }
      found.push({ id, label });
    }
    // Where LinkedIn cannot search it gives the whole facet, so what was typed is looked for here.
    const typed = facetOf(input.kind).typeahead ? '' : input.query.trim().toLowerCase();
    const wanted = found.filter(({ label }) => label.toLowerCase().includes(typed));
    return { ok: true, value: wanted.slice(0, MAX_ROWS) };
  }),
};
