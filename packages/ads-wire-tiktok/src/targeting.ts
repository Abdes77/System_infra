// Whom the ads are shown to (Q41.910). TikTok ignores without an error what does not fit, so
// everything it cannot do is refused here.
import { checkId, refuse } from './refuse.ts';
import words from './vendor/words.json' with { type: 'json' };
import type { WireCategory, WireContext, WireTargeting } from './wire.ts';

export interface Targeting {
  placeIds: string[];
  /** TikTok's codes; empty: every language. */
  languages: string[];
  /** TikTok's age groups; null: no age was asked for. */
  ageGroups: string[] | null;
  gender: WireTargeting['gender'];
  interestIds: string[];
  audienceIds: string[];
  /** The restricted categories in TikTok's words; with one, no age, gender or target is asked. */
  industries: string[];
}

/** First and last year of TikTok's groups of adults. 13 to 17 is never sent. */
const AGE_GROUPS = [
  [18, 24, 'AGE_18_24'],
  [25, 34, 'AGE_25_34'],
  [35, 44, 'AGE_35_44'],
  [45, 54, 'AGE_45_54'],
  [55, 100, 'AGE_55_100'],
] as const;

const INDUSTRIES: Readonly<Record<Exclude<WireCategory, 'political'>, string>> = {
  housing: 'HOUSING',
  employment: 'EMPLOYMENT',
  credit: 'CREDIT',
};

/** The targeting as TikTok's ids and words, or a refusal. */
export function targetingOf(
  _ctx: WireContext,
  { targeting, categories }: { targeting: WireTargeting; categories: readonly WireCategory[] },
): Targeting {
  const { ageMin, ageMax, gender, targets, excludedPlaces } = targeting;
  const industries = unique(categories.map(industryOf));
  const personal = ageMin !== null || ageMax !== null || gender !== 'all' || targets.length > 0;
  if (industries.length > 0 && personal) refuse('restricted_targeting', 'targeting');
  if (!['all', 'female', 'male'].includes(gender)) refuse('not_supported', 'gender');
  if (excludedPlaces.length > 0) refuse('place_excluded', 'excludedPlaces');
  for (const { facet } of targets) {
    if (facet !== 'interest' && facet !== 'audience') refuse('not_supported', 'targets');
  }
  const idsOf = (wanted: string) =>
    unique(targets.filter(({ facet }) => facet === wanted).map(({ id }) => checkId(id, 'targets')));
  return {
    placeIds: placeIdsOf(targeting.places),
    languages: unique(targeting.languages.map(languageOf)),
    ageGroups: ageGroupsOf(ageMin, ageMax),
    gender,
    interestIds: idsOf('interest'),
    audienceIds: idsOf('audience'),
    industries,
  };
}

const unique = (list: string[]): string[] => [...new Set(list)];

function industryOf(category: WireCategory): string {
  if (category === 'political') refuse('political_not_allowed', 'categories');
  if (!Object.hasOwn(INDUSTRIES, category)) refuse('not_supported', 'categories');
  return INDUSTRIES[category];
}

function placeIdsOf(places: WireTargeting['places']): string[] {
  if (places.length === 0) refuse('place_missing', 'places');
  const ids = places.map((place) => {
    if (place.kind === 'radius') refuse('place_radius', 'places');
    if (place.kind !== 'platform') refuse('not_supported', 'places');
    return checkId(place.id, 'places');
  });
  return unique(ids);
}

/** TikTok's code for the language of a BCP 47 tag. Only Chinese has a second script there. */
function languageOf(tag: string): string {
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag);
  } catch {
    return refuse('not_supported', 'languages');
  }
  if (locale.language === 'zh') {
    return locale.maximize().script === 'Hant' ? 'zh-Hant' : 'zh';
  }
  // The tag's own word first: `Intl` writes `bh` as `bho`, but knows that `iw` is `he`.
  const own = tag.toLowerCase().split('-')[0] as string;
  const code = [own, locale.language].find((word) => words.languages.includes(word));
  return code ?? refuse('not_supported', 'languages');
}

/** The groups between the two years; a year that is no border of a group is refused. */
function ageGroupsOf(min: number | null, max: number | null): string[] | null {
  if (min === null && max === null) return null;
  const first = min === null ? 0 : AGE_GROUPS.findIndex(([from]) => from === min);
  const last = max === null ? AGE_GROUPS.length - 1 : AGE_GROUPS.findIndex(([, to]) => to === max);
  if (first < 0) refuse('age_range', 'ageMin');
  if (last < first) refuse('age_range', 'ageMax');
  return AGE_GROUPS.slice(first, last + 1).map(([, , name]) => name);
}
