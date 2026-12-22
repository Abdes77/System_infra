// Who sees the ads and where: the search for places and interests (Q41.714), the targeting of an
// ad set (Q41.718) and Meta's special categories (Q41.717).
import { part, readId, readText } from './answers.ts';
import { member, readAnswer } from './errors.ts';
import { digits, getRequest } from './request.ts';
import { localesOf, zoneOf } from './tables.ts';
import type {
  WireCategory,
  WireContext,
  WireOperations,
  WirePlace,
  WireTarget,
  WireTargeting,
} from './wire.ts';

/** Our ids of places by the member of `geo_locations` they go into; the country is always in them. */
const PLACE_IDS = [
  ['countries', /^country:(?<country>[A-Z]{2})$/],
  ['regions', /^region:(?<country>[A-Z]{2}):(?<key>\d+)$/],
  ['cities', /^city:(?<country>[A-Z]{2}):(?<key>\d+)$/],
  // At Meta the key of a zip holds the country itself.
  ['zips', /^zip:(?<key>(?<country>[A-Z]{2}):[A-Za-z0-9][A-Za-z0-9 -]*)$/],
] as const;

interface PlatformPlace {
  member: (typeof PLACE_IDS)[number][0];
  country: string;
  /** Meta's key; for a country its code. */
  key: string;
}

/** Takes one of our place ids apart; any other form throws. */
export function splitPlaceId(id: string): PlatformPlace {
  for (const [name, form] of PLACE_IDS) {
    const { country, key = country } = form.exec(id)?.groups ?? {};
    if (country !== undefined && key !== undefined) return { member: name, country, key };
  }
  throw new TypeError('the id of a place must be country:US, region:US:1, city:US:1 or zip:US:1');
}

const isWithin = (value: number, least: number, most: number): boolean =>
  Number.isFinite(value) && value >= least && value <= most;

/** A place as a member of `geo_locations`; the country is null for a point on the map. */
function readPlace(place: WirePlace): { member: string; country: string | null; entry: unknown } {
  if (place.kind === 'platform') {
    const { member: name, country, key } = splitPlaceId(place.id);
    return { member: name, country, entry: name === 'countries' ? key : { key } };
  }
  if (place.kind !== 'radius') throw new TypeError('a place must be of the platform or a radius');
  const { latitude, longitude, km } = place;
  if (!isWithin(latitude, -90, 90) || !isWithin(longitude, -180, 180)) {
    throw new TypeError('a radius needs a point on the map');
  }
  if (!isWithin(km, 1, 80)) throw new TypeError('a radius must be 1 to 80 km');
  // Meta counts in miles unless the unit is named.
  const entry = { latitude, longitude, radius: km, distance_unit: 'kilometer' };
  return { member: 'custom_locations', country: null, entry };
}

function geoLocations(places: readonly WirePlace[]): Record<string, unknown[]> {
  const geo: Record<string, unknown[]> = {};
  for (const { member: name, entry } of places.map(readPlace)) {
    // Added in place: with a copy for each place, 60,000 of them would stop the server for seconds.
    geo[name] ??= [];
    geo[name].push(entry);
  }
  return geo;
}

/** WhatsApp has people whose age Meta does not know; unless told, it shows to them too. */
function ages({ ageMin, ageMax }: WireTargeting): object {
  if (ageMin === null && ageMax === null) return {};
  for (const age of [ageMin, ageMax]) {
    if (age !== null && !(Number.isInteger(age) && isWithin(age, 18, 65))) {
      throw new TypeError('an age must be a whole number from 18 to 65');
    }
  }
  if ((ageMin ?? 18) > (ageMax ?? 65)) throw new TypeError('the ages stand in the wrong order');
  return {
    ...(ageMin === null ? {} : { age_min: ageMin }),
    ...(ageMax === null ? {} : { age_max: ageMax }),
    user_age_unknown: false,
  };
}

const GENDERS: ReadonlyMap<WireTargeting['gender'], object> = new Map([
  ['all', {}],
  ['male', { genders: [1] }],
  ['female', { genders: [2] }],
]);

function genders({ gender }: WireTargeting): object {
  const found = GENDERS.get(gender);
  if (!found) throw new TypeError(`Meta has no gender ${gender}`);
  return found;
}

/**
 * One language without a known number drops the whole limit: more people see the ad then, while the
 * other languages alone would leave out people that were asked for.
 */
function locales({ languages }: WireTargeting): object {
  const numbers = languages.map(localesOf);
  const known = numbers.filter((found) => found !== null);
  if (known.length === 0 || known.length < numbers.length) return {};
  return { locales: [...new Set(known.flat())] };
}

function checkFacet(facet: 'place' | WireTarget['facet']): void {
  if (facet !== 'interest') throw new TypeError(`Meta has no ${facet} to target here`);
}

/** One group: any of the interests is enough. */
function interests({ targets }: WireTargeting): object {
  if (targets.length === 0) return {};
  const ids = targets.map(({ facet, id }) => {
    checkFacet(facet);
    return { id: digits(id) };
  });
  return { flexible_spec: [{ interests: ids }] };
}

/**
 * The `targeting` of an ad set; throws on what Meta cannot express. `location_types` is never sent:
 * Meta refuses it (1870199).
 */
export function targetingOf(targeting: WireTargeting): object {
  if (targeting.places.length === 0) throw new TypeError('an ad set needs at least one place');
  const excluded = targeting.excludedPlaces;
  return {
    geo_locations: geoLocations(targeting.places),
    ...(excluded.length === 0 ? {} : { excluded_geo_locations: geoLocations(excluded) }),
    ...ages(targeting),
    ...genders(targeting),
    ...locales(targeting),
    ...interests(targeting),
    // Left out, Meta may show the ads to others than those asked for.
    targeting_automation: { advantage_audience: 0 },
  };
}

/** Meta's names. Ads on politics need a clearance that we do not have. */
const CATEGORIES: ReadonlyMap<WireCategory, string> = new Map([
  ['housing', 'HOUSING'],
  ['employment', 'EMPLOYMENT'],
  ['credit', 'FINANCIAL_PRODUCTS_SERVICES'],
]);

/** Meta's least with a category in the US and Canada; in Europe it is 15 km. */
const CATEGORY_KM = 25;

function categoryName(category: WireCategory): string {
  const name = CATEGORIES.get(category);
  if (name === undefined) throw new TypeError(`ads of the category ${category} cannot be made`);
  return name;
}

/** Where a place lies; throws on one that a category does not allow. */
function categoryCountry(ctx: WireContext, place: WirePlace): string {
  const { member: name, country } = readPlace(place);
  // The 25 km count around a city too, and a city here has no radius of its own.
  if (name === 'zips' || name === 'cities') {
    throw new TypeError('with a special category a place must be a country, a region or a radius');
  }
  if (place.kind === 'radius' && place.km < CATEGORY_KM) {
    throw new TypeError(`with a special category a radius must be ${CATEGORY_KM} km or more`);
  }
  // A point on the map names no country.
  const found = country ?? zoneOf(ctx.timeZone)?.country;
  if (found === undefined) throw new TypeError('the country of the time zone is not known');
  return found;
}

/**
 * Meta's names of the special categories and the countries they count in, both empty without a
 * category. With one, throws on every limit Meta forbids (read 2026-12-22):
 * https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/special-ad-category
 */
export function categoriesOf(
  ctx: WireContext,
  targeting: WireTargeting,
  categories: readonly WireCategory[],
): { names: string[]; countries: string[] } {
  const names = [...new Set(categories.map(categoryName))];
  if (names.length === 0) return { names, countries: [] };
  const { places, excludedPlaces, ageMin, ageMax, gender } = targeting;
  if (ageMin !== null || ageMax !== null || gender !== 'all') {
    throw new TypeError('a special category allows no limit by age or gender');
  }
  if (excludedPlaces.length > 0) throw new TypeError('a special category excludes no place');
  if (places.length === 0) throw new TypeError('a special category needs a place');
  return { names, countries: [...new Set(places.map((place) => categoryCountry(ctx, place)))] };
}

/** The page names no largest number. */
const FOUND = 25;

/** Null for every type our ids do not know, such as `subcity`: it must not pass for a city. */
function readFound(json: unknown): { id: string; label: string } | null {
  const type = member(json, 'type');
  if (type !== 'country' && type !== 'region' && type !== 'city' && type !== 'zip') return null;
  const key = readText(json, 'key');
  const name = readText(json, 'name');
  if (type === 'country') return { id: `country:${key}`, label: name };
  // Small countries have no regions.
  const hasRegion = type !== 'region' && part(json, 'region') !== undefined;
  const region = hasRegion ? [readText(json, 'region')] : [];
  const id = type === 'zip' ? `zip:${key}` : `${type}:${readText(json, 'country_code')}:${key}`;
  return { id, label: [name, ...region, readText(json, 'country_name')].join(', ') };
}

export const findTargets: WireOperations['findTargets'] = {
  effect: 'read',
  build: (_ctx, { query, kind, country }) => {
    if (kind === 'place') {
      if (country !== null && !/^[A-Z]{2}$/.test(country)) {
        throw new TypeError('a country must be two capital letters');
      }
      return getRequest('/search', {
        type: 'adgeolocation',
        location_types: ['country', 'region', 'city', 'zip'],
        q: query,
        country_code: country,
        limit: FOUND,
      });
    }
    checkFacet(kind);
    // Interests are the same in every country.
    return getRequest('/search', { type: 'adinterest', q: query, limit: FOUND });
  },
  parse: (_ctx, { kind }, response) =>
    readAnswer(response, (json) => {
      const items = member(json, 'data');
      if (!Array.isArray(items)) throw new Error('data is no list');
      if (kind !== 'place') {
        checkFacet(kind);
        return items.map((item) => ({ id: readId(item, 'id'), label: readText(item, 'name') }));
      }
      const found = items.map(readFound).filter((place) => place !== null);
      // An id that creating would not take must not be offered.
      for (const { id } of found) splitPlaceId(id);
      return found;
    }),
};
