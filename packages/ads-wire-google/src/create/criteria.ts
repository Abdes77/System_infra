// Whom a campaign reaches (Q41.613): places, languages, ages, gender and excluded words. A limit
// Google does not take is refused and never dropped.
import { accountNamed, type CampaignLetter, digits, holdsPlaceholder } from '../ids.ts';
import type { JsonObject } from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import languages from '../vendor/languages.json' with { type: 'json' };
import type { WirePlace, WireTargeting } from '../wire.ts';

const KEYWORD_LENGTH = 80;
const KEYWORD_WORDS = 10;

/** Google's groups. Its last one has no end. */
const AGES = [
  { from: 18, to: 24, type: 'AGE_RANGE_18_24' },
  { from: 25, to: 34, type: 'AGE_RANGE_25_34' },
  { from: 35, to: 44, type: 'AGE_RANGE_35_44' },
  { from: 45, to: 54, type: 'AGE_RANGE_45_54' },
  { from: 55, to: 64, type: 'AGE_RANGE_55_64' },
  { from: 65, to: null, type: 'AGE_RANGE_65_UP' },
] as const;

const isRadius = (place: WirePlace): boolean => place.kind === 'radius';

/**
 * The value, where every refusal was answered before. A refusal that still comes throws, so that
 * nothing is ever sent without the limit it stands for.
 */
export function accepted<T extends object>(value: T | Refusal): T {
  if ('code' in value) throw new TypeError('a refused input cannot be built');
  return value;
}

// ---------- ages and gender: only an exclusion narrows, so the groups outside are excluded ----------

/**
 * The age groups to exclude. Google does not know the age of some people: any limit leaves them out
 * too, or the ads would go beyond it.
 */
export function ageExclusions(ageMin: number | null, ageMax: number | null): string[] | Refusal {
  const refused = (field: string): Refusal =>
    refusal(
      'age_not_supported',
      `targeting.${field}`,
      'Google Ads has no age group that begins or ends here.',
    );
  if (ageMin !== null && !AGES.some(({ from }) => from === ageMin)) return refused('ageMin');
  if (ageMax !== null && !AGES.some(({ to }) => to === ageMax)) return refused('ageMax');
  const outside = AGES.filter(
    ({ from }) => (ageMin !== null && from < ageMin) || (ageMax !== null && from > ageMax),
  ).map(({ type }): string => type);
  // The lowest age is above the highest: nobody is left.
  if (outside.length === AGES.length) return refused('ageMin');
  return ageMin === null && ageMax === null ? [] : [...outside, 'AGE_RANGE_UNDETERMINED'];
}

/** The genders to exclude. Google reaches people of unknown gender unless they are excluded (C7). */
export function genderExclusions(gender: WireTargeting['gender']): string[] {
  switch (gender) {
    case 'all':
      return [];
    case 'female':
      return ['MALE', 'UNDETERMINED'];
    case 'male':
      return ['FEMALE', 'UNDETERMINED'];
    default:
      throw new TypeError('targeting.gender is not known');
  }
}

// ---------- languages and words ----------

/**
 * Google's number of a BCP 47 language, or null. The end is cut off part by part until the table
 * has it (`en-US`, then `en`), so `zh-Hant-HK` is found as `zh-hant` and not as `zh`.
 */
export function languageNumber(tag: string): string | null {
  const parts = tag.toLowerCase().split('-');
  for (; parts.length > 0; parts.pop()) {
    const known = parts.join('-');
    if (Object.hasOwn(languages, known)) return languages[known as keyof typeof languages];
  }
  return null;
}

/**
 * 1 to 80 characters and at most 10 words, for a keyword and for an excluded one. One that reads like
 * the name of an account, or like a placeholder, would keep the whole request back.
 */
export function isKeyword(text: string): boolean {
  if (typeof text !== 'string') return false;
  const words = text.split(/\s+/).filter((word) => word !== '').length;
  const fits = words >= 1 && words <= KEYWORD_WORDS && [...text].length <= KEYWORD_LENGTH;
  return fits && accountNamed(text) === null && !holdsPlaceholder(text);
}

// ---------- checks and refusals ----------

/** Also interests on Demand Gen: no page says that its ad groups take them (OP6). */
export const targetsRefusal = ({ targets }: WireTargeting): Refusal | null =>
  targets.length === 0
    ? null
    : refusal(
        'target_not_supported',
        'targeting.targets',
        'These targets are not supported for this kind of campaign.',
      );

/** `field` is the member of the input that holds the keywords. */
export const keywordRefusal = (field: string): Refusal =>
  refusal('keyword_not_valid', field, 'A keyword has 1 to 80 characters and at most 10 words.');

/** Demand Gen has excluded keywords on the account only (OP19). */
export const excludedKeywordRefusal = (field: string): Refusal =>
  refusal(
    'keyword_not_supported',
    field,
    'Excluded keywords are not supported for this kind of campaign.',
  );

function checkPlace(place: WirePlace): void {
  if (place.kind === 'platform') {
    digits(place.id, 'place');
    return;
  }
  const { kind, latitude, longitude, km } = place;
  const fits =
    kind === 'radius' &&
    [latitude, longitude, km].every(Number.isFinite) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    km > 0;
  if (!fits) throw new TypeError('a place does not have the expected form');
}

/** Throws for targeting that breaks the contract. */
export function checkTargeting({ places, excludedPlaces, gender }: WireTargeting): void {
  for (const place of [...places, ...excludedPlaces]) checkPlace(place);
  genderExclusions(gender);
}

/** Everything about places and people that a campaign of the kind cannot have. */
export function targetingRefusal(letter: CampaignLetter, targeting: WireTargeting): Refusal | null {
  const { places, excludedPlaces } = targeting;
  if (places.length === 0) {
    return refusal(
      'places_required',
      'targeting.places',
      'A campaign needs at least one place, or Google would show it worldwide.',
    );
  }
  const badRadius = (field: string): Refusal =>
    refusal(
      'radius_not_supported',
      `targeting.${field}`,
      'A radius is possible only as a chosen place of a search campaign.',
    );
  if (letter !== 'S' && places.some(isRadius)) return badRadius('places');
  if (excludedPlaces.some(isRadius)) return badRadius('excludedPlaces');
  // The ad group refuses them too, and a campaign without an ad group would be left over.
  const targets = targetsRefusal(targeting);
  if (targets !== null) return targets;
  // On Demand Gen the ad group has the ages and the gender, but they are refused here already.
  const ages = ageExclusions(targeting.ageMin, targeting.ageMax);
  if ('code' in ages) return ages;
  // Search campaigns get no language, so none can be wrong there.
  if (letter !== 'S' && targeting.languages.some((tag) => languageNumber(tag) === null)) {
    return refusal(
      'language_not_supported',
      'targeting.languages',
      'Google Ads has no such language.',
    );
  }
  return null;
}

export function negativeKeywordsRefusal(
  letter: CampaignLetter,
  negativeKeywords: readonly string[],
): Refusal | null {
  if (letter === 'D' && negativeKeywords.length > 0) {
    return excludedKeywordRefusal('negativeKeywords');
  }
  return negativeKeywords.every(isKeyword) ? null : keywordRefusal('negativeKeywords');
}

// ---------- the criteria ----------

const microDegrees = (degrees: number): number => Math.round(degrees * 1_000_000);

function placeCriterion(place: WirePlace): JsonObject {
  if (place.kind === 'platform') {
    return { location: { geoTargetConstant: `geoTargetConstants/${digits(place.id, 'place')}` } };
  }
  return {
    proximity: {
      geoPoint: {
        latitudeInMicroDegrees: microDegrees(place.latitude),
        longitudeInMicroDegrees: microDegrees(place.longitude),
      },
      radius: place.km,
      radiusUnits: 'KILOMETERS',
    },
  };
}

/** Google refuses the whole request for a repeated one, such as `en-US` beside `en-GB`. */
function unique(criteria: readonly JsonObject[]): JsonObject[] {
  return [...new Map(criteria.map((criterion) => [JSON.stringify(criterion), criterion])).values()];
}

/**
 * The criteria of a campaign, in a fixed order. No `status` stands on an exclusion (C8). What the
 * campaign's kind does not take was refused before.
 */
export function campaignCriteria(
  letter: CampaignLetter,
  targeting: WireTargeting,
  negativeKeywords: readonly string[],
): JsonObject[] {
  const excluded = (criterion: JsonObject): JsonObject => ({ negative: true, ...criterion });
  const criteria = [
    ...targeting.places.map(placeCriterion),
    ...targeting.excludedPlaces.map((place) => excluded(placeCriterion(place))),
  ];
  if (letter !== 'S') {
    for (const tag of targeting.languages) {
      const languageConstant = `languageConstants/${digits(languageNumber(tag), 'language')}`;
      criteria.push({ language: { languageConstant } });
    }
  }
  if (letter !== 'D') {
    const ages = accepted(ageExclusions(targeting.ageMin, targeting.ageMax));
    criteria.push(
      ...ages.map((type) => excluded({ ageRange: { type } })),
      ...genderExclusions(targeting.gender).map((type) => excluded({ gender: { type } })),
    );
  }
  const words = negativeKeywords.map((text) =>
    excluded({ keyword: { text, matchType: 'PHRASE' } }),
  );
  return unique([...criteria, ...words]);
}
