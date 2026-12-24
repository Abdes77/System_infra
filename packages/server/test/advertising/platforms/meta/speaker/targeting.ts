// Whom an ad set is shown to. Written from docs/research/advertising-wire-meta.md, section
// `createAdGroup`, and its table of languages.
//
// Lost on the way: every label, and the country of a region or a city, which Meta names by its key alone.
// The order of places of different kinds is lost too; they are heard in the order of `PLACES`.
import { entriesOf, idOf, meaningOf, objectOf, refuse, textOf } from './request.ts';
import type { Json } from './types.ts';

/** Meta's numbers that stand on a page of its own, as far as the fixtures use them. */
const LANGUAGES = { 5: 'de', 6: 'en-US' };

function numberOf(name: string, value: Json | undefined, least: number, most: number): number {
  if (typeof value !== 'number' || value < least || value > most) {
    return refuse(`${name} is ${JSON.stringify(value)}`);
  }
  return value;
}

const place = (id: string): Json => ({ kind: 'platform', id });
const keyOf = (one: Json) => textOf('key', objectOf('a place', one, { required: ['key'] }).key);

const PLACES: Readonly<Record<string, (one: Json) => Json>> = {
  countries: (one) =>
    /^[A-Z]{2}$/.test(String(one)) ? place(`country:${one}`) : refuse(`the country ${one}`),
  regions: (one) => place(`region:${idOf(keyOf(one))}`),
  cities: (one) => place(`city:${idOf(keyOf(one))}`),
  zips: (one) => {
    const key = keyOf(one);
    return /^[A-Z]{2}:[\w -]+$/.test(key) ? place(`zip:${key}`) : refuse(`the zip ${key}`);
  },
  custom_locations: (one) => {
    const { latitude, longitude, radius, distance_unit } = objectOf('a point', one, {
      required: ['latitude', 'longitude', 'radius', 'distance_unit'],
    });
    // Meta counts in miles unless it is told otherwise.
    if (distance_unit !== 'kilometer') refuse('a radius that is not in kilometres');
    return {
      kind: 'radius',
      latitude: numberOf('latitude', latitude, -90, 90),
      longitude: numberOf('longitude', longitude, -180, 180),
      km: numberOf('radius', radius, 1, 80),
    };
  },
};

function placesHeard(name: string, value: Json | undefined): Json[] {
  const groups = objectOf(name, value, { optional: Object.keys(PLACES) });
  const heard = Object.entries(PLACES).flatMap(([group, hear]) =>
    groups[group] === undefined ? [] : entriesOf(group, groups[group]).map(hear),
  );
  return heard.length > 0 ? heard : refuse(`${name} without a place`);
}

function ageHeard(name: string, value: Json | undefined): number | null {
  if (value === undefined) return null;
  const age = numberOf(name, value, 13, 65);
  return Number.isInteger(age) ? age : refuse(`${name} is ${age}`);
}

function interestsHeard(value: Json | undefined): Json[] {
  if (value === undefined) return [];
  const [group, ...others] = entriesOf('flexible_spec', value);
  // Several groups narrow each other; the input has one list, of which any is enough.
  if (others.length > 0) refuse('flexible_spec with several groups');
  const { interests } = objectOf('flexible_spec', group, { required: ['interests'] });
  return entriesOf('interests', interests).map((one) => ({
    facet: 'interest',
    id: idOf(textOf('id', objectOf('an interest', one, { required: ['id'] }).id)),
  }));
}

/** `countries`: all that a campaign tells of its targeting, and only with a category. */
export function targetingHeard(
  from: { targeting: Json | undefined } | { countries: Json },
): Record<string, Json> {
  if ('countries' in from) {
    return { places: placesHeard('special_ad_category_country', { countries: from.countries }) };
  }
  const targeting = objectOf('targeting', from.targeting, {
    required: ['geo_locations', 'targeting_automation'],
    optional: [
      ...['excluded_geo_locations', 'age_min', 'age_max', 'user_age_unknown'],
      ...['genders', 'locales', 'flexible_spec'],
    ],
  });
  const automation = objectOf('targeting_automation', targeting.targeting_automation, {
    required: ['advantage_audience'],
  });
  if (automation.advantage_audience !== 0) refuse('an audience that Meta may widen');
  const excluded = targeting.excluded_geo_locations;
  const ageMin = ageHeard('age_min', targeting.age_min);
  const ageMax = ageHeard('age_max', targeting.age_max);
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) refuse('age_min is above age_max');
  // Left out, people whose age Meta does not know count as in.
  const unknown = ageMin === null && ageMax === null ? undefined : false;
  if (targeting.user_age_unknown !== unknown) refuse('user_age_unknown does not fit the ages');
  const { genders, locales } = targeting;
  return {
    places: placesHeard('geo_locations', targeting.geo_locations),
    excludedPlaces: excluded === undefined ? [] : placesHeard('excluded_geo_locations', excluded),
    // Without `locales` there is no limit, or one with a language that has no number: not told apart.
    ...(locales === undefined
      ? {}
      : {
          languages: entriesOf('locales', locales).map((one) =>
            meaningOf('the language', one, LANGUAGES),
          ),
        }),
    ageMin,
    ageMax,
    gender: genders === undefined ? 'all' : genderHeard(genders),
    targets: interestsHeard(targeting.flexible_spec),
  };
}
const genderHeard = (value: Json) =>
  meaningOf('genders', value, { '[1]': 'male', '[2]': 'female' });
